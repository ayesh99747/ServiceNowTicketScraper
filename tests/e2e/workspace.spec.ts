import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import type { RecordSnapshot } from "../../src/shared/types.ts";
import { attachments, unscrollable, dropdown, input, longIncident, overview, OVERVIEW_PATH, sidePanel, variantForm, workspace, WORKSPACE_PATH, type WorkspacePage } from "../fixtures/workspace.ts";

let bundle = "";
test.beforeAll(async () => {
  const options = { bundle: true, write: false, format: "iife", globalName: "Extraction" } as const;
  const contents = 'export * from "./src/content/adapters/registry.ts"; export { inOneScan } from "./src/content/dom.ts";';
  bundle = (await build({ stdin: { contents, resolveDir: "." }, ...options })).outputFiles[0]!.text;
});

async function open(page: Page, content: WorkspacePage, path = WORKSPACE_PATH) {
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: workspace(content) }));
  await page.goto(`https://instance.test${path}`);
  await page.addScriptTag({ content: `${bundle}; window.Extraction = Extraction;` });
  await page.waitForTimeout(150); // The first screenful renders by itself.
}
const extract = (page: Page) => page.evaluate("Extraction.extractRecord(document)") as Promise<RecordSnapshot | null>;
const valuesOf = (record: RecordSnapshot | null) => Object.fromEntries(record!.fields.map((f) => [f.label, f.value]));
const small = (fields = [input("number", "Number", "INC1")]): WorkspacePage => ({ sections: [{ title: "Main", fields }], tiles: [] });

test("reads the record on screen, never one from another tab", async ({ page }) => {
  await open(page, longIncident);
  const record = await extract(page);
  expect(record).toMatchObject({ adapterId: "workspace", table: "incident", displayValue: "INC0020002", url: "https://instance.test/incident.do?sys_id=0123456789abcdef0123456789abcdef" });
  expect(JSON.stringify(record)).not.toMatch(/WRONG|do not export|hunter2/);
});

test("reads each kind of field as displayed", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 3000 });
  const tall = longIncident.sections.flatMap(({ fields }) => fields);
  // One field per page, so that each is on screen.
  const values: Record<string, string> = {};
  for (let i = 0; i < tall.length; i += 3) {
    await open(page, small(tall.slice(i, i + 3)));
    Object.assign(values, valuesOf(await extract(page)));
  }
  expect(values).toEqual({
    Number: "INC0020002", Caller: "Beth Anglin", State: "In Progress", Channel: "", "Watch list": "Abel Tuter, Fred Luddy",
    Active: "Yes", Description: "Line one\nLine two", "Rich text": "One\n\nTwo", "Opened by": "System Administrator", Owner: "",
  });
});

test("says which fields and entries are not loaded instead of calling them empty", async ({ page }) => {
  await open(page, longIncident);
  const record = (await extract(page))!;
  expect(record.fields.find((f) => f.name === "number")).toMatchObject({ label: "Number", section: "Overview", value: "INC0020002" });
  expect(record.fields.find((f) => f.name === "owner")).toEqual({ name: "owner", label: "Owner", section: "Details", value: "", unread: true });
  expect(record.activity.unread).toBeGreaterThan(0);
  expect(record.activity.warnings[0]).toMatch(/of 20 activity entries loaded/);
});

test("loads the rest by scrolling, then puts the page back", async ({ page }) => {
  await open(page, longIncident);
  const result = (await page.evaluate(`(async () => {
    const form = [...document.querySelector("macroponent-shell").shadowRoot.querySelectorAll("sn-record-page")].at(-1).shadowRoot.querySelector("now-record-form-section-column-layout");
    form.scrollTop = 37;
    const events = [];
    for (const type of ["click", "focusin", "input", "change", "keydown"]) document.addEventListener(type, () => events.push(type), true);
    const seen = {};
    await Extraction.loadRest(document, () => {
      for (const f of Extraction.extractRecord(document).fields) if (!f.unread) seen[f.name] = f.value;
    }, new AbortController().signal);
    return { seen, events, scrollTop: form.scrollTop, activity: Extraction.extractRecord(document).activity };
  })()`)) as { seen: object; events: string[]; scrollTop: number; activity: RecordSnapshot["activity"] };
  expect(Object.keys(result.seen).toSorted()).toEqual(["active", "caller_id", "contact_type", "description", "number", "opened_by", "owner", "rich", "state", "watch_list"]);
  expect(result.scrollTop).toBe(37);
  expect(result.events).toEqual([]);
  expect(result.activity).toMatchObject({ unread: 0, warnings: [] });
  expect(result.activity.entries.map((e) => e.text)).toEqual(Array.from({ length: 20 }, (_, i) => `Entry ${i + 1}\nsecond line`));
  expect(result.activity.entries[0]).toMatchObject({ kind: "work_note", label: "Work notes", author: "Abel Tuter", timestamp: "2026-02-09 10:00:00" });
});

test("stops loading when the popup closes and gives up on fields that never load", async ({ page }) => {
  await open(page, { ...small([input("number", "Number", "INC1"), ...["a", "b", "c", "d", "e", "f"].map((name) => ({ name, html: "", dead: true }))]) });
  const elapsed = (await page.evaluate(`(async () => {
    const time = async (signal) => { const start = performance.now(); await Extraction.loadRest(document, () => {}, signal); return performance.now() - start; };
    return [await time(AbortSignal.timeout(200)), await time(new AbortController().signal)];
  })()`)) as number[];
  expect(elapsed[0]).toBeLessThan(600);
  expect(elapsed[1]).toBeLessThan(6000);
});

test("says why it stopped loading", async ({ page }) => {
  await open(page, longIncident);
  const outcomes = await page.evaluate(`(async () => {
    const cancelled = await Extraction.loadRest(document, () => {}, AbortSignal.timeout(100));
    const now = Date.now;
    let calls = 0;
    Date.now = () => now() + (calls++ > 20 ? 61_000 : 0);
    const timedOut = await Extraction.loadRest(document, () => {}, new AbortController().signal);
    Date.now = now;
    return [cancelled, timedOut, await Extraction.loadRest(document, () => {}, new AbortController().signal)];
  })()`);
  expect(outcomes).toEqual(["cancelled", "timed-out", "end"]);
});

test("classifies entries by component and translated compose label", async ({ page }) => {
  await open(page, {
    ...small(),
    tiles: [
      { label: "Arbeitsnotizen", time: "2026-01-04 08:00:00", body: `note <a href="/sys_attachment.do?sys_id=${"a".repeat(32)}">trace.log</a>` },
      { label: "Kommentare", time: "2026-01-03 08:00:00", body: "reply", author: '<img class="avatar" src="/sys_attachment.do?sys_id=1">Abel' },
      { label: "Prüfnotiz", time: "2026-01-02 08:00:00", body: "unknown" },
      { tag: "audit-tile", label: "Feldänderungen", time: "2026-01-01 08:00:00", body: "Status: Neu" },
      { tag: "email-tile", label: "E-Mail", time: "2025-12-31 08:00:00", body: "Hallo", extra: "<button>Show more</button>" },
    ],
    compose: { comments: "Kommentare (sichtbar)", work_notes: "Arbeitsnotizen" },
  });
  const { activity } = (await extract(page))!;
  expect(activity.entries.map((e) => e.kind)).toEqual(["email", "field_change", "other", "comment", "work_note"]);
  expect(activity.entries[1]!.text).toBe("Status: Neu");
  // The picture next to an author is not an attachment.
  expect(activity.entries.map((e) => !!e.files)).toEqual([false, false, false, false, true]);
  expect(activity.warnings).toEqual([expect.stringContaining("1 entry is shortened")]);
});

test("takes the innermost record from the address, and recognises new ones", async ({ page }) => {
  await open(page, small(), `/now/cwf/agent/record/sn_customerservice_case/${"a".repeat(32)}/sub/record/u_custom_task/${"b".repeat(32)}`);
  expect(await extract(page)).toMatchObject({ table: "u_custom_task", url: `https://instance.test/u_custom_task.do?sys_id=${"b".repeat(32)}` });
  await open(page, small(), "/now/sow/record/problem/-1_uid_1");
  expect(await extract(page)).toMatchObject({ table: "problem", url: "", warnings: ["This record has not been saved yet."] });
});

test("mentions collapsed sections and a stated count beyond what is listed", async ({ page }) => {
  const content = small();
  content.sections.push({ title: "Closure", folded: true, fields: [dropdown("close_code", "Code", "1", "Solved")] });
  await open(page, { ...content, tiles: [{ label: "Work notes", time: "2026-01-04 08:00:00", body: "x" }], total: 5 });
  const record = (await extract(page))!;
  expect(record.warnings).toEqual(["Fields in collapsed sections are left out: Closure."]);
  expect(record.fields.map((f) => f.name)).toEqual(["number"]);
  expect(record.activity.warnings).toEqual(["1 of 5 activity entries loaded. The rest are missing from this export."]);
});

for (const [name, variant] of Object.entries({
  "has no box of its own": { formStyle: "display:contents" },
  "has an unfamiliar name": { formTag: "sn-custom-form" },
  "has unfamiliar field wrappers": { fieldTag: "sn-record-duration-connected" },
  "is not inside a form component": { formTag: "sn-panel" },
})) {
  test(`finds a form that ${name}`, async ({ page }) => {
    await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: variantForm(variant) }));
    await page.goto(`https://instance.test${WORKSPACE_PATH}`);
    await page.addScriptTag({ content: `${bundle}; window.Extraction = Extraction;` });
    const record = await extract(page);
    expect(valuesOf(record)).toEqual({ Number: "INC0009009", "Short description": "Email is down" });
    // A guess at the layout has to be admitted.
    expect(record!.warnings).toHaveLength("formTag" in variant ? 1 : 0);
  });
}

test("does not mistake the fields on an Overview tab for the form", async ({ page }) => {
  const show = async (html: string) => {
    await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: html }));
    await page.goto(`https://instance.test${OVERVIEW_PATH}`);
    await page.addScriptTag({ content: `${bundle}; window.Extraction = Extraction;` });
  };
  await show(overview());
  expect(await extract(page)).toBeNull();
  // Without a tab it can recognise, it still guesses, and says so.
  await show(overview("Einzelheiten"));
  expect((await extract(page))!.warnings).toEqual([expect.stringContaining("Overview")]);
});

test("goes by the tabs above the form, whatever the form is called", async ({ page }) => {
  const show = async (html: string) => {
    await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: html }));
    await page.goto(`https://instance.test${OVERVIEW_PATH}`);
    await page.addScriptTag({ content: `${bundle}; window.Extraction = Extraction;` });
  };
  // A summary built from the usual form component is still only a summary, and says so.
  await show(overview("Details", "now-record-form-section-connected"));
  expect(await extract(page)).toMatchObject({ partial: true, warnings: [expect.stringContaining("from the Overview tab")] });
  // The Details tab of a side panel has no say over a form next to it.
  await show(sidePanel);
  const record = await extract(page);
  expect(valuesOf(record)).toEqual({ Number: "CUST1" });
  expect(record!.partial).toBeUndefined();
  expect(await page.evaluate("Extraction.unopenedFormTab(document)")).toBeNull();
});

test("knows the Details tab by its name in any language", async ({ page }) => {
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: overview("Einzelheiten", "", "details") }));
  await page.goto(`https://instance.test${OVERVIEW_PATH}`);
  await page.addScriptTag({ content: `${bundle}; window.Extraction = Extraction;` });
  expect(await extract(page)).toBeNull();
  expect(await page.evaluate("Extraction.unopenedFormTab(document).textContent")).toBe("Einzelheiten");
});

test("does not repeat a dropdown's text, and keeps an amount next to its currency", async ({ page }) => {
  const both = (name: string, shown: string, value: string) => ({ name, html: `<label>${name}</label><button aria-haspopup="listbox">${shown}</button><input value="${value}">` });
  await open(page, small([both("state", "In Progress", "In Progress"), both("cost", "USD", "12.50")]));
  expect(valuesOf(await extract(page))).toEqual({ state: "In Progress", cost: "USD 12.50" });
});

test("notices a shortened post and the stated total in another language", async ({ page }) => {
  const tile = (extra: string, day: number) => ({ label: "Work notes", time: `2026-01-0${day} 08:00:00`, body: "x", extra });
  await open(page, { ...small(), tiles: [tile('<button aria-expanded="false">Mehr anzeigen</button>', 2), tile('<button aria-expanded="false" aria-haspopup="menu">Aktionen</button>', 1)] });
  await page.evaluate(`{
    const find = (root) => [...root.querySelectorAll("*")].flatMap((el) => [el, ...(el.shadowRoot ? find(el.shadowRoot) : [])]);
    const total = find(document).filter((el) => /total activities/.test(el.textContent) && !el.children.length && el.tagName === "SPAN").at(-1);
    total.className = "activity-count";
    total.textContent = "Insgesamt 7 Aktivitäten";
  }`);
  const { activity } = (await extract(page))!;
  expect(activity.entries.map((entry) => !!entry.shortened)).toEqual([false, true]);
  expect(activity.warnings[0]).toMatch(/^2 of 7 activity entries loaded/);
});

test("tells unsaved records apart", async ({ page }) => {
  const key = async () => (await extract(page))!.draftKey;
  await open(page, small(), "/now/sow/record/problem/-1_uid_1");
  const first = await key();
  expect(first).toBeTruthy();
  expect(await key()).toBe(first);
  await page.evaluate(`history.replaceState(null, "", "/now/sow/record/problem/-1_uid_2")`);
  expect(await key()).not.toBe(first);
});

test("walks the page once per look", async ({ page }) => {
  await open(page, longIncident);
  const walks = await page.evaluate(`(() => {
    let count = 0;
    const original = document.querySelectorAll;
    document.querySelectorAll = function (selector) { if (selector === "*") count++; return original.call(this, selector); };
    Extraction.inOneScan(document, () => { Extraction.extractRecord(document); Extraction.unopenedFormTab(document); });
    return count;
  })()`);
  expect(walks).toBe(1);
});

async function openHtml(page: Page, html: string) {
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto(`https://instance.test${WORKSPACE_PATH}`);
  await page.addScriptTag({ content: `${bundle}; window.Extraction = Extraction;` });
}

test("lists only attachments that go with the record", async ({ page }) => {
  const names = async () => (await extract(page))!.attachments!.map(({ name }) => name);
  await openHtml(page, attachments(false));
  expect(await names()).toEqual(["own.log", "card.log", "second.log"]);
  // With a second form on screen, what is next to that one is not taken for this record's.
  await openHtml(page, attachments(true));
  expect(await names()).toEqual(["own.log", "card.log"]);
});

test("does not claim to have seen all activity unless it got to the end", async ({ page }) => {
  const load = (signal = "new AbortController().signal", during = "") => page.evaluate(`Extraction.loadRest(document, () => { ${during} }, ${signal})`);
  await openHtml(page, unscrollable);
  expect((await extract(page))!.activity.warnings[0]).toContain("only holds the activity near where you have scrolled");
  expect(await load()).toBe("cannot-scroll");
  await open(page, longIncident);
  expect(await load("AbortSignal.timeout(100)")).toBe("cancelled");
  expect(await load(undefined, `history.replaceState(null, "", "/now/sow/record/incident/${"9".repeat(32)}")`)).toBe("record-changed");
  await open(page, longIncident);
  expect(await load()).toBe("end");
});

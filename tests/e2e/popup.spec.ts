import { OVERVIEW_PATH, VIRTUAL_PATH, WORKSPACE_PATH } from "../fixtures/workspace.ts";
import { expect, test } from "./extension.ts";

/** The table as the export names it, such as "Change Request" or "Requested Item (sc_req_item)". */
const tableLine = (table: string) => new RegExp(`- Table: .*${table.replace("u_", "").replaceAll("_", ".")}`, "i");
const box = (field: string) => `[data-field="${field}"] input`;

test("copies exactly what the preview shows", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  // Capture instead of writing, so running the tests never replaces the developer's own clipboard.
  await popup.evaluate("navigator.clipboard.writeText = async (text) => { window.copied = text; }");
  await popup.click("#copy");
  await expect.poll(() => popup.text("#status")).toBe("Copied to clipboard");
  const copied = await popup.evaluate<string>("window.copied");
  expect(copied).toBe(await popup.preview());
  expect(copied).toContain("# Incident INC0010001");
  expect(copied).toContain("Internal work note");
  expect(copied).not.toMatch(/do not export|hunter2|unsent draft/);
});

test("finds a form that loads late inside the Next Experience shell", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/now/nav/ui/classic/params/target/incident.do`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title"), { timeout: 10_000 }).toBe("INC0010001");
});

test("remembers the selection separately for each table", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  let popup = await extension.openPopup();
  await expect.poll(() => popup.text("#field-count")).toBe("10 of 10 fields");
  await popup.click("#deselect-all");
  await popup.click(box("state"));
  expect(await popup.text("#field-count")).toBe("1 of 10 fields");
  expect(await popup.preview()).not.toContain("Caller");

  await extension.page.goto(`${extension.url}/problem.do`);
  popup = await extension.openPopup();
  await expect.poll(() => popup.text("#field-count")).toBe("1 of 1 fields");

  await extension.page.goto(`${extension.url}/incident.do`);
  popup = await extension.openPopup();
  await expect.poll(() => popup.text("#field-count")).toBe("1 of 10 fields");
  expect(await popup.evaluate(`document.querySelector('${box("state")}').checked`)).toBe(true);

  // Only the host name, field names and toggles are stored, never anything from the record.
  const stored = await popup.evaluate<string>("chrome.storage.local.get().then(JSON.stringify)");
  expect(Object.keys(JSON.parse(stored))).toEqual(["instance:localhost:table:incident"]);
  expect(stored).not.toMatch(/INC0010001|Abel|In Progress/);

  await popup.click("#select-all");
  expect(await popup.text("#field-count")).toBe("10 of 10 fields");
});

test("follows changes to the page while open", async ({ extension }) => {
  const { page } = extension;
  await page.goto(`${extension.url}/incident.do`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  await page.evaluate(() => {
    const cards = document.querySelector("#sn_form_inline_stream_entries")!;
    const older = cards.lastElementChild!.cloneNode(true) as Element;
    older.querySelector(".date-calendar")!.textContent = "2026-03-01 09:00:00";
    cards.append(older);
  });
  await expect.poll(() => popup.preview()).toContain("### 2026-03-01 09:00:00");
});

for (const table of ["problem", "change_request", "sc_req_item", "u_facility_ticket"]) {
  test(`reads ${table}`, async ({ extension }) => {
    await extension.page.goto(`${extension.url}/${table}.do`);
    const popup = await extension.openPopup();
    await expect.poll(() => popup.preview()).toMatch(tableLine(table));
  });
}

test("explains itself when there is nothing to read", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/now/sow/record/incident/1`);
  let popup = await extension.openPopup();
  await expect.poll(() => popup.text("#message-title")).toBe("No record found on this page");
  expect(await popup.text("#message-body")).toContain("usually called Details");
  await extension.page.goto(`${extension.url}/incident_list.do`);
  popup = await extension.openPopup();
  await expect.poll(() => popup.text("#message-body")).toContain("Open a single record");
});

test("loads the rest of a workspace record on request", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}${WORKSPACE_PATH}`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0020002");
  await expect.poll(() => popup.text("#warnings")).toMatch(/selected fields have not been loaded.*of 20 activity entries loaded/s);
  await info.attach("workspace", { body: await popup.screenshot(), contentType: "image/png" });

  await popup.click("#load-rest");
  await expect.poll(() => popup.preview(), { timeout: 12_000 }).toContain("- Completeness: No gaps detected");
  await expect.poll(() => popup.evaluate("document.querySelector('#notice').hidden && document.querySelector('#loading').hidden")).toBe(true);
  const preview = await popup.preview();
  expect(preview).toContain("- **Opened by:** System Administrator");
  expect(preview).toContain("### 2026-02-28 10:00:00 | Customer-facing comment | Abel Tuter");
  expect(preview).not.toMatch(/WRONG|not loaded|do not export|hunter2/);
  await info.attach("workspace-loaded", { body: await popup.screenshot(), contentType: "image/png" });
});

test("keeps the copy button in view when the window is short", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  await info.attach("popup", { body: await popup.screenshot(), contentType: "image/png" });
  // Guards the premise: this window is short enough for Chrome to cut the popup down.
  expect(await popup.evaluate("document.documentElement.scrollHeight > innerHeight")).toBe(true);
  expect(await popup.evaluate("document.querySelector('#copy').getBoundingClientRect().bottom <= innerHeight")).toBe(true);
  expect(await popup.evaluate("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
});

test("reads a workspace form inside closed shadow roots", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/now/sow/record/incident/${"c".repeat(32)}`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0009009");
  expect(await popup.preview()).toContain("- **Short description:** Email is down");
});

test("copies the page structure without any record content when nothing is found", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/now/sow/record/incident/${"d".repeat(32)}`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#message-body")).toContain("usually called Details");
  await popup.evaluate("navigator.clipboard.writeText = async (text) => { window.copied = text; }");
  await popup.click("#copy-structure");
  await expect.poll(() => popup.text("#structure-status")).toBe("Copied to clipboard");
  await info.attach("structure", { body: await popup.screenshot(), contentType: "image/png" });
  const copied = await popup.evaluate<string>("window.copied");
  expect(copied).toContain("Frame /now/sow/record/*/*");
  expect(copied).toMatch(/macroponent-<id> \(closed, .*has table\)\n sn-overview \(.*has name\)/);
  expect(copied).not.toMatch(/secret|[0-9a-f]{32}/i);
});

test("opens the Details tab from Overview, only when asked", async ({ extension }, info) => {
  const { page } = extension;
  await page.goto(`${extension.url}${OVERVIEW_PATH}`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#message-title")).toBe("The record's fields are on another tab");
  await info.attach("overview", { body: await popup.screenshot(), contentType: "image/png" });
  expect(await page.evaluate("clicks")).toEqual([]);

  await popup.click("#open-details");
  await expect.poll(() => popup.text("#title")).toBe("INC0009009");
  expect(await popup.text("#field-count")).toBe("2 of 2 fields");
  expect(await popup.preview()).not.toMatch(/OVERVIEW ONLY|not one the extension knows/);
  expect(await page.evaluate("clicks")).toEqual(["Details"]);
});

test("switches a tab in one visible frame, and in none when there is a choice", async ({ extension }) => {
  const { page } = extension;
  const clicks = () => Promise.all(page.frames().slice(1).map((frame) => frame.evaluate("clicks.length")));
  await page.goto(`${extension.url}/two-frames`);
  let popup = await extension.openPopup();
  await expect.poll(() => popup.text("#message-title")).toBe("No record found on this page");
  await popup.click("#open-details");
  await page.waitForTimeout(300);
  expect(await clicks()).toEqual([0, 0]);

  await page.goto(`${extension.url}/hidden-frame`);
  popup = await extension.openPopup();
  await expect.poll(() => popup.text("#message-title")).toBe("The record's fields are on another tab");
  await popup.click("#open-details");
  await expect.poll(() => popup.text("#title")).toBe("INC0009009");
  expect(await clicks()).toEqual([0, 1]);
});

test("offers the full form when a summary was read", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/now/sow/summary/record/incident/1`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#warnings")).toContain("from the Overview tab");
  await popup.click("#open-details-notice");
  await expect.poll(() => popup.text("#title")).toBe("INC0009009");
  await expect.poll(() => popup.text("#warnings")).not.toContain("Overview");
});

test("keeps entries that the page removes while scrolling", async ({ extension }) => {
  await extension.page.goto(`${extension.url}${VIRTUAL_PATH}`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#activity")).toContain("Work notes (internal): 4");
  // The page states no total, so the space it leaves for other entries is the only sign of them.
  expect(await popup.text("#warnings")).toContain("only holds the activity near where you have scrolled");
  expect(await popup.evaluate("document.querySelector('#load-rest').checkVisibility()")).toBe(true);
  await popup.click("#load-rest");
  await expect.poll(() => popup.text("#activity"), { timeout: 12_000 }).toContain("Work notes (internal): 30");
  await expect.poll(() => popup.evaluate("document.querySelector('#load-rest').checkVisibility()")).toBe(false);
  const preview = await popup.preview();
  const texts = [...preview.matchAll(/^> (.+)$/gm)].map((match) => match[1]);
  expect(texts).toEqual(Array.from({ length: 30 }, (_, i) => (i === 18 || i === 19 ? "Same text" : `Entry ${i + 1}`)));
});

test("privacy mode leaves out the identifier and field changes, and says what remains", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  let popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  await popup.click("#include-link");
  await popup.click("#deselect-all");
  await popup.click("#privacy");
  const preview = await popup.preview();
  expect(preview).toMatch(/^# Incident\n/);
  expect(preview).not.toMatch(/INC0010001|localhost|Field changes/);
  expect(await popup.text("#privacy-summary")).toMatch(/^Still included: 0 selected fields, .*work note.*can mention names or values/);
  expect(await popup.evaluate("document.querySelector('[data-kind=field_change] input').disabled")).toBe(true);
  await info.attach("privacy", { body: await popup.screenshot(), contentType: "image/png" });

  popup = await extension.openPopup();
  await expect.poll(() => popup.evaluate("document.querySelector('#privacy').checked")).toBe(true);
});

test("saves presets separately for each table", async ({ extension }, info) => {
  const { page } = extension;
  const kind = (name: string) => `[data-kind="${name}"] input`;
  const open = async (table: string) => {
    await page.goto(`${extension.url}/${table}.do`);
    const popup = await extension.openPopup();
    await expect.poll(() => popup.preview()).toMatch(tableLine(table));
    return popup;
  };
  type Popup = Awaited<ReturnType<typeof open>>;
  const name = async (popup: Popup, text: string) => {
    await popup.evaluate(`document.querySelector("#preset-name").value = ${JSON.stringify(text)}`);
    await popup.click("#preset-confirm");
  };
  const shown = (popup: Popup) => popup.evaluate<string>("document.querySelector('#preset').selectedOptions[0].text");
  const choose = (popup: Popup, text: string) =>
    popup.evaluate(`{ const s = document.querySelector("#preset"); s.value = [...s.options].find((o) => o.text === ${JSON.stringify(text)}).value; s.dispatchEvent(new Event("change")); }`);

  let popup = await open("incident");
  await popup.click("#deselect-all");
  await popup.click(box("short_description"));
  await popup.click(kind("work_note"));
  await popup.click(kind("field_change"));
  await popup.click("#preset-create");
  await name(popup, "Customer response");
  await expect.poll(() => shown(popup)).toBe("Customer response");
  expect(await popup.preview()).toContain("Customer-facing");
  expect(await popup.preview()).not.toContain("Internal work note");

  await popup.click(box("state"));
  await popup.click(kind("comment"));
  await popup.click(kind("work_note"));
  expect(await shown(popup)).toBe("Edited: Customer response");
  await info.attach("preset-edited", { body: await popup.screenshot(), contentType: "image/png" });
  await popup.click("#preset-revert");
  expect(await shown(popup)).toBe("Customer response");
  expect(await popup.text("#field-count")).toBe("1 of 10 fields");
  await popup.click(box("state"));
  await popup.click(kind("comment"));
  await popup.click(kind("work_note"));
  await popup.click("#preset-create");
  await name(popup, "customer response");
  expect(await popup.text("#preset-problem")).toBe("A preset with this name already exists.");
  await info.attach("preset", { body: await popup.screenshot(), contentType: "image/png" });
  await name(popup, "Troubleshooting");
  await expect.poll(() => shown(popup)).toBe("Troubleshooting");
  expect(await popup.preview()).not.toContain("Customer-facing");

  await choose(popup, "Customer response");
  expect(await popup.text("#field-count")).toBe("1 of 10 fields");
  expect(await popup.evaluate(`document.querySelector('${box("state")}').checked`)).toBe(false);
  expect(await popup.preview()).toContain("Customer-facing");
  await info.attach("preset-active", { body: await popup.screenshot(), contentType: "image/png" });

  // Presets belong to one table, so another can have a different one of the same name.
  popup = await open("problem");
  expect(await shown(popup)).toBe("No presets yet");
  await popup.click("#include-link");
  await popup.click("#preset-create");
  await name(popup, "Customer response");
  await expect.poll(() => shown(popup)).toBe("Customer response");

  popup = await open("incident");
  expect(await shown(popup)).toBe("Customer response");
  expect(await popup.text("#field-count")).toBe("1 of 10 fields");
  expect(await popup.preview()).not.toContain("- Link:");
  await popup.click("#include-link");
  await popup.click("#preset-update");
  await expect.poll(() => shown(popup)).toBe("Customer response");

  await popup.click("#preset-rename");
  await name(popup, "Reply");
  await expect.poll(() => shown(popup)).toBe("Reply");
  await popup.click("#preset-delete");
  await popup.click("#preset-cancel");
  expect(await shown(popup)).toBe("Reply");
  await popup.click("#preset-delete");
  await popup.click("#preset-confirm");
  await expect.poll(() => shown(popup)).toBe("No preset");
  expect(await popup.text("#field-count")).toBe("10 of 10 fields");

  await choose(popup, "Troubleshooting");
  expect(await popup.text("#field-count")).toBe("2 of 10 fields");
  await choose(popup, "No preset");
  expect(await popup.text("#field-count")).toBe("10 of 10 fields");
  expect(await popup.evaluate("[...document.querySelectorAll('#activity-kinds input')].every((box) => box.checked)")).toBe(true);
  // What is unticked without a preset still carries over to the next record.
  await popup.click(box("state"));
  popup = await open("incident");
  expect(await shown(popup)).toBe("No preset");
  expect(await popup.text("#field-count")).toBe("9 of 10 fields");

  const stored = await popup.evaluate<string>("chrome.storage.local.get().then(JSON.stringify)");
  const names = (table: string) => JSON.parse(stored)[`instance:localhost:presets:${table}`].map((p: { name: string }) => p.name);
  expect([names("incident"), names("problem")]).toEqual([["Troubleshooting"], ["Customer response"]]);
  expect(stored).not.toMatch(/INC0010001|Abel|In Progress/);
});

test("keeps presets from when all tables shared one list", async ({ extension }) => {
  const { page } = extension;
  await page.goto(`${extension.url}/incident.do`);
  let popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  await popup.evaluate(`(async () => {
    const activity = { comment: true, work_note: true, field_change: true, email: true, other: true };
    const preset = (id) => ({ id, name: id, fields: ["state"], activity, includeEmpty: false, includeLink: false, privacy: false });
    await chrome.storage.local.set({ presets: [preset("one"), preset("two")], "table:incident": { selectByDefault: false, exceptions: { state: true }, preset: { id: "one", edited: false } } });
  })()`);
  const options = () => popup.evaluate<string[]>("[...document.querySelector('#preset').options].map((o) => o.text)");

  await page.goto(`${extension.url}/problem.do`);
  popup = await extension.openPopup();
  await expect.poll(options).toEqual(["No presets yet"]);
  await page.goto(`${extension.url}/incident.do`);
  popup = await extension.openPopup();
  await expect.poll(options).toEqual(["No preset", "one", "two"]);
  expect(await popup.evaluate("document.querySelector('#preset').value")).toBe("one");
  expect(await popup.evaluate("chrome.storage.local.get('presets')")).toEqual({});
});

test("suggests redactions, lets the user review them, and copies the result", async ({ extension }, info) => {
  const { page } = extension;
  const open = async (table = "incident") => {
    await page.goto(`${extension.url}/${table}.do`);
    const popup = await extension.openPopup();
    await expect.poll(() => popup.preview()).toMatch(tableLine(table));
    return popup;
  };
  type Popup = Awaited<ReturnType<typeof open>>;
  const row = (popup: Popup, text: string) => popup.evaluate(`[...document.querySelectorAll("#findings li")].find((li) => li.innerText.includes(${JSON.stringify(text)})).querySelector("input").click()`);
  const markButton = (field: string) => `[data-field="${field}"] .mark`;

  let popup = await open();
  expect(await popup.preview()).toContain("abel@example.com");
  expect(await popup.evaluate("document.querySelector('.mark')")).toBeNull();

  await popup.click("#redact");
  expect(await popup.evaluate("document.querySelector('#redaction-caution').getClientRects().length && document.querySelector('#redaction-caution').offsetHeight")).toBeLessThan(48); // Two lines at most, since fonts differ in width.
  expect(await popup.text("#redaction-caution")).toMatch(/can miss things.*cannot guarantee anonymity/);
  // Hidden until asked for, in case the screen is shared.
  expect(await popup.evaluate("document.querySelector('.redaction').innerHTML")).not.toContain("abel@example.com");
  expect(await popup.evaluate("document.querySelector('#preview mark').title")).toBe("Email address, hidden");
  await popup.click("#reveal-all");
  expect(await popup.text("#findings")).toContain("abel@example.com");
  expect(await popup.preview()).toMatch(/\[EMAIL_1\]/);
  expect(await popup.preview()).not.toContain("abel@example.com");
  expect(await popup.preview()).toContain("may have missed some");
  expect(await popup.evaluate("document.querySelector('#preview mark').title")).toBe("Replaces: abel@example.com");

  // Leaving one in, then taking it out again.
  await row(popup, "abel@example.com");
  expect(await popup.preview()).toContain("abel@example.com");
  expect(await popup.text("#findings")).toContain("left in");
  await row(popup, "abel@example.com");
  expect(await popup.preview()).not.toContain("abel@example.com");

  // The same for a whole field that has something sensitive inside it.
  await popup.click(markButton("caller_id.email"));
  await row(popup, "abel@example.com");
  expect(await popup.text("#findings")).toContain("left in");
  await row(popup, "left in");
  expect(await popup.preview()).not.toContain("abel@example.com");
  await popup.click(markButton("caller_id.email"));

  // A sensitive caller is also hidden as the author of comments, even with the field left out.
  await popup.click(markButton("caller_id"));
  expect(await popup.preview()).not.toContain("Abel Tuter");
  await popup.click(box("caller_id"));
  expect(await popup.preview()).not.toContain("Abel Tuter");
  expect(await popup.evaluate(`document.querySelector('${markButton("caller_id")}').getAttribute("aria-pressed")`)).toBe("true");
  await popup.click(box("caller_id"));

  await popup.evaluate(`{ const t = document.querySelector("#redact-patterns"); t.value = "INC#######"; t.dispatchEvent(new Event("input")); }`);
  expect(await popup.preview()).toMatch(/^# Incident \[ID_1\]/);
  await info.attach("redaction", { body: await popup.screenshot(), contentType: "image/png" });
  await popup.evaluate("document.querySelector('.redaction details').open = true");
  await popup.evaluate("document.querySelector('.formats').scrollIntoView({ block: 'end' })");
  await info.attach("redaction-settings", { body: await popup.screenshot(), contentType: "image/png" });

  await popup.evaluate("navigator.clipboard.writeText = async (text) => { window.copied = text; }");
  await popup.click("#copy");
  await expect.poll(() => popup.text("#status")).toBe("Copied to clipboard");
  const copied = await popup.evaluate<string>("window.copied");
  expect(copied).toBe(await popup.preview());
  expect(copied).not.toMatch(/abel|INC0010001/i);

  // On for every table and unaffected by presets, but each table has its own sensitive fields.
  popup = await open("problem");
  expect(await popup.evaluate("document.querySelector('#redact').checked")).toBe(true);
  popup = await open();
  expect(await popup.preview()).not.toMatch(/abel|INC0010001/i);
  const stored = await popup.evaluate<string>("chrome.storage.local.get().then(JSON.stringify)");
  expect(JSON.parse(stored)["instance:localhost:sensitive:incident"]).toEqual(["caller_id"]);
  expect(JSON.parse(stored)["instance:localhost:sensitive:problem"]).toBeUndefined();
  expect(stored).not.toMatch(/INC0010001|Abel|example\.com/);
});

test("searches, filters, pins and selects fields by section", async ({ extension }, info) => {
  const { page } = extension;
  const open = async () => {
    await page.goto(`${extension.url}/incident.do`);
    const popup = await extension.openPopup();
    await expect.poll(() => popup.text("#title")).toBe("INC0010001");
    return popup;
  };
  let popup = await open();
  const set = (selector: string, value: string) =>
    popup.evaluate(`{ const el = document.querySelector("${selector}"); el.value = "${value}"; el.dispatchEvent(new Event(el.matches("select") ? "change" : "input")); }`);
  const listed = () => popup.evaluate<string[]>("[...document.querySelectorAll('#fields [data-field]')].map((row) => row.dataset.field)");
  const count = () => popup.text("#field-count");
  const wholeSection = (name: string) => `[data-section="section:${name}"] legend input`;
  const box3 = (name: string) => popup.evaluate(`{ const b = document.querySelector('${wholeSection(name)}'); b.indeterminate ? "some" : b.checked ? "all" : "none" }`);

  // A search limits what the buttons change, but not what is exported. The list must not jump meanwhile.
  const top = () => popup.evaluate<number>("document.querySelector('#choices').getBoundingClientRect().top");
  const unfiltered = await top();
  await set("#field-search", "descr");
  expect(await listed()).toEqual(["short_description", "description"]);
  expect(await popup.preview()).toContain("Caller");
  expect(await popup.text("#deselect-all")).toBe("Deselect shown");
  expect(await top()).toBe(unfiltered);
  await info.attach("search", { body: await popup.screenshot(), contentType: "image/png" });
  await popup.click("#deselect-all");
  expect(await count()).toBe("8 of 10 fields");
  await set("#field-search", "nothing like it");
  expect(await popup.text("#no-fields")).toBe("No fields match your search.");
  expect(await popup.evaluate(`{
    const event = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    document.querySelector("#field-search").dispatchEvent(event);
    event.defaultPrevented && document.querySelector("#field-search").value === ""
  }`)).toBe(true);
  expect((await listed()).length).toBe(10);

  // Sections
  expect(await box3("Incident")).toBe("some");
  await popup.click(wholeSection("Incident"));
  expect([await box3("Incident"), await count()]).toEqual(["all", "10 of 10 fields"]);
  await popup.click(wholeSection("Incident"));
  expect([await box3("Incident"), await box3("Closure Information"), await count()]).toEqual(["none", "all", "3 of 10 fields"]);

  // Selected only: a field just unticked stays until the view is chosen again.
  await set("#field-view", "selected");
  expect(await listed()).toEqual(["watch_list", "knowledge", "duration"]);
  await popup.click(box("knowledge"));
  expect(await count()).toBe("2 of 10 fields");
  expect(await listed()).toContain("knowledge");
  await set("#field-view", "all");
  await set("#field-view", "selected");
  expect(await listed()).toEqual(["watch_list", "duration"]);
  await set("#field-view", "unloaded");
  expect(await popup.text("#no-fields")).toBe("Every field on this form has been loaded.");
  await set("#field-view", "all");

  // Channel is the only empty field.
  await popup.click("#select-populated");
  expect(await count()).toBe("9 of 10 fields");
  expect(await popup.evaluate(`document.querySelector('${box("contact_type")}').checked`)).toBe(false);

  // Pins move a field up without changing the export, and are remembered.
  const before = await popup.preview();
  await popup.evaluate(`{ const pin = document.querySelector('[data-field="duration"] .pin'); pin.focus(); pin.click(); }`);
  expect((await listed())[0]).toBe("duration");
  expect(await popup.evaluate("document.activeElement.matches('[data-field=\"duration\"] .pin')")).toBe(true);
  expect(await popup.preview()).toBe(before);
  expect(await count()).toBe("9 of 10 fields");
  await popup.click("#redact");
  await info.attach("pinned", { body: await popup.screenshot(), contentType: "image/png" });
  popup = await open();
  expect((await listed())[0]).toBe("duration");
  expect(JSON.parse(await popup.evaluate<string>("chrome.storage.local.get().then(JSON.stringify)"))["instance:localhost:pinned:incident"]).toEqual(["duration"]);
  await popup.click('[data-field="duration"] .pin');
  expect((await listed())[0]).toBe("number");
});

test("lists the fields a workspace has not loaded", async ({ extension }) => {
  await extension.page.goto(`${extension.url}${WORKSPACE_PATH}`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0020002");
  await popup.evaluate(`{ const view = document.querySelector("#field-view"); view.value = "unloaded"; view.dispatchEvent(new Event("change")); }`);
  const values = () => popup.evaluate<string[]>("[...document.querySelectorAll('#fields .value')].map((el) => el.innerText)");
  const unloaded = await values();
  expect(unloaded.length).toBeGreaterThan(0);
  expect(new Set(unloaded)).toEqual(new Set(["Not loaded"]));
  expect(await popup.text("#view-unloaded")).toBe(`Not loaded (${unloaded.length})`);
  await popup.click("#load-rest");
  await expect.poll(values, { timeout: 12_000 }).toEqual([]);
  expect(await popup.text("#no-fields")).toBe("Every field on this form has been loaded.");
});

test("exports in three formats, with a prompt the user can change", async ({ extension }, info) => {
  const { page } = extension;
  const open = async () => {
    await page.goto(`${extension.url}/incident.do`);
    const popup = await extension.openPopup();
    await expect.poll(() => popup.text("#title")).toBe("INC0010001");
    return popup;
  };
  let popup = await open();
  const pick = (id: string, text: string) =>
    popup.evaluate(`{ const s = document.querySelector("#${id}"); s.value = [...s.options].find((o) => o.text === "${text}").value; s.dispatchEvent(new Event("change")); }`);
  const type = (id: string, text: string) => popup.evaluate(`document.querySelector("#${id}").value = ${JSON.stringify(text)}`);
  const preview = () => popup.preview();
  const prompts = () => popup.evaluate<string[]>("[...document.querySelector('#prompt').options].map((o) => o.text)");

  expect(await preview()).toMatch(/^# Incident INC0010001\n\n## Export information\n\n- Table: Incident\n- Exported: \d{4}-\d\d-\d\d \d\d:\d\d UTC\n/);
  await info.attach("markdown", { body: await popup.screenshot(), contentType: "image/png" });

  await pick("prompt", "Handover");
  expect(await preview()).toMatch(/^# Task\n\nWrite a handover note[\s\S]*\n\n# Incident INC0010001\n/);
  await pick("format", "Plain text");
  expect(await preview()).toMatch(/^TASK\nWrite a handover note[\s\S]*\nIncident INC0010001\n=+\n/);
  expect(await popup.text("#copy")).toBe("Copy text");
  await pick("format", "JSON");
  await popup.click("#redact");
  const json = JSON.parse(await preview());
  expect(json.task).toMatch(/^Write a handover note/);
  expect(json.record.fields.find((f: { name: string }) => f.name === "caller_id.email").value).toBe("[EMAIL_1]");
  expect(json.export.redaction).toEqual({ enabled: true, valuesReplaced: 1 });
  expect(json.activity.map((e: { audience: string | null }) => e.audience)).toEqual([null, "customer-facing", "internal"]);
  await popup.evaluate("navigator.clipboard.writeText = async (text) => { window.copied = text; }");
  await popup.click("#copy");
  await expect.poll(() => popup.text("#status")).toBe("Copied to clipboard");
  expect(await popup.evaluate("window.copied")).toBe(await preview());
  await popup.click("#redact");
  await pick("format", "Markdown");

  // Changing a built-in prompt, then getting the original back.
  await popup.click("#prompt-edit");
  await info.attach("prompt-form", { body: await popup.screenshot(), contentType: "image/png" });
  await type("prompt-text", "Hand it over.");
  await popup.click("#prompt-form button:not([type])");
  expect(await preview()).toMatch(/^# Task\n\nHand it over\.\n/);
  await popup.click("#prompt-edit");
  await popup.click("#prompt-remove");
  expect(await popup.text("#prompt-remove")).toBe("Confirm: reset to original");
  await popup.click("#prompt-remove");
  expect(await preview()).toContain("Write a handover note");

  // A new one, which is remembered along with the format.
  await pick("prompt", "No prompt");
  expect(await preview()).toMatch(/^# Incident/);
  await popup.click("#prompt-edit");
  await type("prompt-name", "summary");
  await type("prompt-text", "Draft a reply.");
  await popup.click("#prompt-form button:not([type])");
  expect(await popup.text("#prompt-problem")).toBe("A prompt with this name already exists.");
  await type("prompt-name", "Reply");
  // Said rather than cut short, since the end of a long paste would go unnoticed.
  await popup.evaluate(`{ const t = document.querySelector("#prompt-text"); t.value = "x".repeat(20001); }`);
  await popup.evaluate('document.querySelector("#prompt-text").dispatchEvent(new Event("input"))');
  expect(await popup.text("#prompt-problem")).toContain("It has 20,001.");
  await popup.click("#prompt-form button:not([type])");
  expect(await popup.text("#prompt-problem")).toBe("Shorten the prompt to 20,000 characters. It has 20,001.");
  expect(await prompts()).not.toContain("Reply");
  await type("prompt-text", "Draft a reply.");
  await popup.click("#prompt-form button:not([type])");
  await pick("format", "Plain text");
  popup = await open();
  await expect.poll(preview).toMatch(/^TASK\nDraft a reply\.\n/);
  expect(await prompts()).toEqual(["No prompt", "Summary", "Troubleshooting", "Handover", "Reply"]);
  await popup.click("#prompt-edit");
  await popup.click("#prompt-remove");
  await popup.click("#prompt-remove");
  expect(await prompts()).toEqual(["No prompt", "Summary", "Troubleshooting", "Handover"]);
  expect(await preview()).toMatch(/^Incident INC0010001/);
});

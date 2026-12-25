import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import type { RecordSnapshot } from "../../src/shared/types.ts";
import { card, customTable, field, form, incident, pages, requestedItem, section, stream, tabs, text } from "../fixtures/pages.ts";

let bundle = "";
test.beforeAll(async () => {
  const result = await build({
    entryPoints: ["src/content/adapters/registry.ts"],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "Extraction",
  });
  bundle = result.outputFiles[0]!.text;
});

async function extract(page: Page, html: string, path = "/record.do"): Promise<RecordSnapshot | null> {
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto(`https://instance.test${path}`);
  return page.evaluate(`${bundle}; Extraction.extractRecord(document)`);
}

const valuesOf = (record: RecordSnapshot | null) => Object.fromEntries(record!.fields.map((f) => [f.label, f.value]));
const streamWarnings = async (page: Page, activity: string, fields = "") =>
  (await extract(page, form("incident", "Incident", "INC1", text("incident.number", "Number", "INC1") + fields + activity)))!.activity.warnings;

test("identifies the record and reads each field type as displayed", async ({ page }) => {
  const record = await extract(page, incident);
  expect(record).toMatchObject({ table: "incident", tableLabel: "Incident", displayValue: "INC0010001" });
  expect(record!.url).toBe("https://instance.test/incident.do?sys_id=0123456789abcdef0123456789abcdef");
  expect(valuesOf(record)).toEqual({
    Number: "INC0010001",
    Caller: "Abel Tuter",
    Email: "abel@example.com",
    State: "In Progress",
    Channel: "",
    "Short description": "Email <down>",
    Description: "Line one\n# Not a heading\n\nLine three",
    "Watch list": "Beth Anglin, Fred Luddy",
    Knowledge: "Yes",
    Duration: "1 day 2 hours",
  });
  expect(record!.warnings).toEqual([]);
});

test("groups fields by tab, whether or not the tab is open", async ({ page }) => {
  const record = await extract(page, incident);
  const sections = Object.fromEntries(record!.fields.map((f) => [f.label, f.section]));
  expect(sections).toMatchObject({ Number: "Incident", "Watch list": "Notes", Knowledge: "Closure Information" });
});

test("reads activity oldest first and separates comments from work notes", async ({ page }) => {
  const { activity } = (await extract(page, incident))!;
  expect(activity.warnings).toEqual([]);
  expect(activity.entries).toEqual([
    { kind: "field_change", label: "Field changes", author: "System", timestamp: "2026-03-03 09:00:00", text: "", changes: [{ field: "State", change: "In Progress was New" }] },
    { kind: "comment", label: "Additional comments", author: "Abel Tuter", timestamp: "2026-03-04 10:00:00", text: "Any news?", changes: [] },
    { kind: "work_note", label: "Work notes", author: "System Administrator", timestamp: "2026-03-04 11:00:00", text: "Restarted exchange.\nStill failing.", changes: [] },
  ]);
});

test("reads catalog variables and currency on a requested item", async ({ page }) => {
  const record = await extract(page, requestedItem);
  expect(valuesOf(record)).toEqual({ Item: "Standard Laptop", Price: "USD 1,500.00", "Additional software": "Photoshop", Size: "Large" });
  expect(record!.fields.at(-1)!.section).toBe("Variables");
});

test("lists the names of attachments", async ({ page }) => {
  expect((await extract(page, requestedItem))!.attachments).toEqual([{ name: "error.log", size: "12 KB" }, { name: "Screen shot 1.png", size: "" }, { name: "[URGENT] logs.txt", size: "" }, { name: "syslog", size: "3 MB" }]);
  expect((await extract(page, incident))!.attachments).toEqual([]);
});

test("reads custom tables, rich text, and never exports a bare sys_id", async ({ page }) => {
  const record = await extract(page, customTable);
  expect(record!.table).toBe("u_facility_ticket");
  expect(valuesOf(record)).toEqual({ Room: "4B", Details: "First\n\n- one\n- two", Owner: "" });
  expect(record!.activity.present).toBe(false);
  expect(record!.activity.warnings[0]).toContain("does not show an activity stream");
});

test("reads live content from a rich text editor", async ({ page }) => {
  const editor = `<textarea id="kb.text" style="display:none">old</textarea><iframe id="kb.text_ifr" srcdoc="<body id=tinymce><p>edited</p><p>twice</p></body>"></iframe>`;
  const record = await extract(page, form("kb", "Knowledge", "KB1", field("kb.text", "Text", editor, { type: "html" })));
  expect(valuesOf(record)).toEqual({ Text: "edited\n\ntwice" });
});

test("classifies translated journal labels using the form's own field names", async ({ page }) => {
  const journal = (name: string, label: string) => field(`incident.${name}`, label, "<textarea></textarea>", { type: "journal_input" });
  const cards = card({ label: "Arbeitsnotizen", time: "2026-01-02 08:00:00", body: "a" }) + card({ label: "Kommentare", time: "2026-01-01 08:00:00", body: "b" }) + card({ label: "Prüfnotiz", time: "2026-01-01 07:00:00", body: "c" });
  const record = await extract(page, form("incident", "Störung", "INC1", journal("comments", "Kommentare (sichtbar)") + journal("work_notes", "Arbeitsnotizen") + stream(cards)));
  expect(record!.activity.entries.map((e) => e.kind)).toEqual(["other", "comment", "work_note"]);
});

test("reads a loaded email and warns about one that is not", async ({ page }) => {
  const link = '<a class="stream-action" action-type="show-email">Show email details</a>';
  const cards =
    card({ label: "Email sent", time: "2026-01-02 08:00:00", changes: [["Subject", "Update"]], extra: link }) +
    card({ label: "Email sent", time: "2026-01-01 08:00:00", extra: `${link}<iframe class="activity-stream-email-iframe" srcdoc="<p>Dear Abel</p>"></iframe>` });
  const { entries, warnings } = (await extract(page, form("incident", "Incident", "INC1", text("incident.number", "Number", "INC1") + stream(cards))))!.activity;
  expect(entries.map((e) => [e.kind, e.text])).toEqual([["email", "Dear Abel"], ["email", ""]]);
  expect(warnings).toEqual([expect.stringContaining("body of 1 email is not loaded")]);
});

test.describe("warns that history may be incomplete", () => {
  const one = card({ time: "2026-01-05 08:00:00", body: "x" });
  const cases: [string, string, RegExp, string?][] = [
    ["load-more control", stream(one, { footer: "<button>Show more</button>" }), /Older activity has not been loaded/],
    ["loading indicator", stream(one, { footer: '<span class="icon-loading">…</span>' }), /still loading/],
    ["stated count", stream(one, { header: "<h3>Activities: 12</h3>" }), /reports 12 activity entries but only 1 loaded/],
    ["display limit", stream(one.repeat(250)), /default display limit of 250/],
    ["page filter", stream(one + card({ body: "y", style: "display:none" })), /1 activity entry is hidden/],
    ["gap after creation", stream(one), /^(?!.*2026-01-01).*created more than a day before/, text("incident.sys_created_on", "Created", "2026-01-01 08:00:00")],
  ];
  for (const [name, activity, expected, fields] of cases) {
    test(name, async ({ page }) => {
      expect(await streamWarnings(page, activity, fields)).toEqual([expect.stringMatching(expected)]);
    });
  }

  test("but not for a complete one", async ({ page }) => {
    const created = text("incident.sys_created_on", "Created", "2026-01-05 07:59:00");
    expect(await streamWarnings(page, stream(one, { header: "<h3>Activities: 1</h3>" }), created)).toEqual([]);
  });
});

test("warns about unsaved edits and new records", async ({ page }) => {
  const content = text("incident.short_description", "Short description", "edited");
  const edited = await extract(page, form("incident", "Incident", "INC1", content, '<input type="hidden" id="sys_original.incident.short_description" value="before">'));
  expect(edited!.warnings).toEqual(["The form has unsaved edits in: Short description."]);
  const fresh = await extract(page, form("incident", "Incident", "", content, '<input type="hidden" id="sys_row" value="-1">'));
  expect(fresh).toMatchObject({ url: "", warnings: ["This record has not been saved yet."] });
});

test("leaves out hidden sections when the form is not using tabs", async ({ page }) => {
  const content = section("A", text("incident.a", "A", "1")) + section("B", text("incident.b", "B", "2"), "display:none");
  const hiddenTabs = `<div style="display:none">${tabs({ caption: "A" }, { caption: "B" })}</div>`;
  expect(valuesOf(await extract(page, form("incident", "Incident", "INC1", hiddenTabs + content)))).toEqual({ A: "1" });
});

test("finds nothing on a list", async ({ page }) => {
  expect(await extract(page, pages["/incident_list.do"]!, "/incident_list.do")).toBeNull();
});

test("leaves the page untouched", async ({ page }) => {
  await extract(page, incident);
  const html = () => page.evaluate(() => document.documentElement.outerHTML);
  const before = await html();
  await page.evaluate(`${bundle}; Extraction.extractRecord(document)`);
  expect(await html()).toBe(before);
});

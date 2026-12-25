import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeCollection } from "../../src/popup/session/export-summary.ts";
import { noNarrowing, selectEntries } from "../../src/shared/activity/activity-filter.ts";
import { collect, type Collection, isIn, isStale, move, newCollection, renderCollection } from "../../src/shared/collection/collection.ts";
import { markOf } from "../../src/shared/export/last-export.ts";
import { compare } from "../../src/shared/collection/compare.ts";
import { defaultPreferences, type TablePreferences } from "../../src/shared/preferences.ts";
import { defaultRedaction, redactRecord } from "../../src/shared/privacy/redact.ts";
import type { ActivityEntry, RecordSnapshot } from "../../src/shared/types.ts";

const now = new Date("2026-01-02T10:00:00Z");
const note = (text: string): ActivityEntry => ({ kind: "work_note", label: "Work notes", author: "Abel", timestamp: "2026-01-01 10:00:00", text, changes: [] });
const record = (number: string, fields: Record<string, string>, entries: ActivityEntry[] = []): RecordSnapshot => ({
  adapterId: "classic", table: "incident", tableLabel: "Incident", displayValue: number, url: `https://dev1.example.com/${number}`, warnings: [],
  fields: Object.entries({ number, ...fields }).map(([name, value]) => ({ name, label: name.toUpperCase(), section: "", value })),
  activity: { present: true, loading: false, unread: 0, entries, warnings: [] },
});
const add = (to: Collection, r: RecordSnapshot, { redacted = false, kept = [] as string[], prefs = {} as Partial<TablePreferences> } = {}) => {
  const all = { ...defaultPreferences(), ...prefs };
  return collect(to, {
    record: r, identity: r.url, prefs: all, now, rules: "none", selection: selectEntries(r, all, noNarrowing(), now),
    redact: (ledger) => redactRecord(r, { ...defaultRedaction(), enabled: redacted }, new Set(), new Set(kept), undefined, ledger),
    redaction: redacted ? { looksForAll: true } : null,
  });
};
const text = ({ records }: Collection, format: "markdown" | "text" | "json" = "markdown", prompt = "") => renderCollection(records, format, { now, boundary: "b1" }, prompt);

test("holds only what was selected and not redacted, and adds a record once", () => {
  let all = add(newCollection(), record("INC1", { state: "Secret state", caller: "beth@example.com" }, [note("Hello")]), { redacted: true, prefs: { exceptions: { state: false } } });
  assert.doesNotMatch(JSON.stringify(all), /Secret state|beth@/);
  assert.deepEqual([isIn(all, "https://dev1.example.com/INC1"), isIn(all, "https://dev1.example.com/INC2"), isIn(null, "x")], [true, false, false]);
  all = add(all, record("INC2", { state: "New" }));
  all = add(all, record("INC1", { state: "Closed" }));
  assert.deepEqual(all.records.map(({ doc }) => doc.identifier), ["INC1", "INC2"]);
  assert.match(text(all), /\*\*STATE:\*\* Closed/);
});
test("a private record is not named", () => {
  const all = add(newCollection(), record("INC1", { state: "New" }), { prefs: { privacy: true } });
  assert.doesNotMatch(JSON.stringify(all), /INC1/);
  assert.match(text(all), /# Record 1 of 1: Incident\n/);
});
test("a placeholder means the same in all of the records, and never something a record says itself", () => {
  let all = add(newCollection(), record("INC1", { caller: "abel@example.com" }, [note("See [EMAIL_2], written by someone")]), { redacted: true });
  all = add(all, record("INC2", { caller: "carl@example.com" }, [note("abel@example.com called")]), { redacted: true });
  const value = (i: number) => all.records[i]!.doc.fields.find(({ name }) => name === "caller")!.value;
  assert.deepEqual([value(0), value(1), all.records[1]!.doc.entries[0]!.text], ["[EMAIL_1]", "[EMAIL_3]", "[EMAIL_1] called"]);
  assert.deepEqual(all.records.map(({ redaction }) => redaction?.replaced), [1, 2]);
  const left = add(all, record("INC3", { caller: "dora@example.com" }), { redacted: true, kept: ["email:dora@example.com"] });
  assert.deepEqual([left.records[2]!.redaction?.replaced, left.records[2]!.redaction?.leftIn], [0, 1]);
});
test("writes every record as it is on its own, in each format", () => {
  let all = add(newCollection(), record("INC1", { state: "New" }), { redacted: true });
  all = add(all, record("INC2", { state: "Closed" }, [note("Fixed")]));
  const markdown = text(all, "markdown", "Compare these.");
  assert.ok(markdown.startsWith("# Task\n\nCompare these.\n\n# Record collection\n\n- Records: 2\n- Relationship: Collected one by one"));
  assert.match(markdown, /- Redaction: On for 1 of 2 records\. The same placeholder/);
  assert.match(markdown, /# Record 1 of 2: Incident INC1\n[^]*# Record 2 of 2: Incident INC2\n/);
  assert.equal(markdown.match(/BEGIN RECORD CONTENT b1/g)?.length, 2);
  assert.match(text(all, "text", "Compare these."), /^TASK\nCompare these\.\n\nRECORD COLLECTION\n=+\n\nRecords: 2\n/);
  const json = JSON.parse(text(all, "json", "Compare these."));
  assert.deepEqual([json.task, json.collection.records, json.records.map((one: any) => one.record.identifier), json.records[1].activity[0].text], ["Compare these.", 2, ["INC1", "INC2"], "Fixed"]);
  assert.equal(json.records[0].export.exportedAt, now.toISOString());
});
test("survives storage, which only keeps JSON", () => {
  const all = add(newCollection(), record("INC1", { state: "New" }, [note("x")]), { redacted: true });
  assert.equal(text(JSON.parse(JSON.stringify(all))), text(all));
});

test("compares field by field, and says what records share", () => {
  let all = newCollection();
  all = add(all, record("INC1", { state: "New", ci: "Mail 01", group: "Network", only: "x" }));
  all = add(all, record("INC2", { state: "New", ci: "mail  01", group: "Service Desk", none: "" }));
  all = add(all, record("INC3", { state: "New", ci: "Web 02", owner: "" }));
  all.records[2]!.doc.fields.push({ name: "group", label: "GROUP", section: "", value: "", unread: true });
  const { same, shared, different, single } = compare(all.records);
  assert.deepEqual([same, shared, different].map((rows) => rows.map(({ name }) => name)), [["state"], ["ci"], ["group"]]);
  assert.deepEqual(shared[0]!.cells.map((cell) => cell.shared), [true, true, false]);
  assert.deepEqual(different[0]!.cells.map(({ text: value, notLoaded }) => notLoaded ? "?" : value), ["Network", "Service Desk", "?"]);
  assert.equal(single, 1);
});
test("sums up for how many records something holds", () => {
  let all = add(newCollection(), record("INC1", { caller: "abel@example.com" }), { redacted: true });
  all = add(all, record("INC2", {}, [note("x"), note("y")]));
  const { title, counts, checks } = summarizeCollection(all.records, 10);
  assert.equal(title, "2 records: Incident INC1, Incident INC2");
  assert.deepEqual(counts.map(({ count, of }) => `${count} ${of}`), ["3 fields", "2 internal work notes"]);
  assert.deepEqual(checks.map(({ text: line, isFine }) => `${isFine ? "✓" : "⚠"} ${line}`), [
    "⚠ Redaction is off, in 1 of 2 records", "✓ Redaction enabled, in 1 of 2 records", "✓ 1 sensitive value replaced", "⚠ Internal work notes included, in 1 of 2 records",
  ]);
});
test("goes by the user's order, and says which one is primary and how they are related", () => {
  let all = add(newCollection(), record("INC1", {}));
  all = add(add(all, record("INC2", {})), record("PRB3", {}));
  const [one, , three] = all.records.map(({ key }) => key) as [string, string, string];
  const order = ({ records }: Collection) => records.map(({ doc }) => doc.identifier);
  assert.deepEqual(order(move(all, three, -1)), ["INC1", "PRB3", "INC2"]);
  assert.deepEqual([order(move(all, one, -1)), order(move(all, three, 1)), order(move(all, "gone", 1))], [order(all), order(all), order(all)]);
  const about = { primary: three, relationship: "Both caused by\n# PRB3" };
  const write = (format: "markdown" | "text" | "json", records = all.records) => renderCollection(records, format, { now, boundary: "b1" }, "", about);
  // One line, so that it cannot pass for a heading.
  assert.match(write("markdown"), /\n- Relationship: Both caused by \\?# PRB3 \(in the words of the user[^\n]*\n- Primary record: Record 3, which the user marked/);
  assert.match(write("text"), /Primary record: Record 3,/);
  const { collection } = JSON.parse(write("json"));
  assert.deepEqual([collection.primaryRecord, collection.relationship.startsWith("Both caused by # PRB3 (")], [3, true]);
  // Not if it is left out.
  assert.doesNotMatch(write("markdown", all.records.slice(0, 2)), /Primary record/);
});
test("knows when the record on screen has changed since", () => {
  const before = record("INC1", { state: "New" });
  const all = add(add(newCollection(), before), record("INC2", {}));
  const stale = (r: RecordSnapshot) => all.records.map((one) => isStale(all, one, { identity: r.url, mark: markOf(r) }));
  assert.deepEqual(stale(before), [false, false]);
  assert.deepEqual(stale(record("INC1", { state: "Closed" })), [true, false]);
  assert.doesNotMatch(JSON.stringify(all.records[0]!.mark), new RegExp(markOf(before)));
});
test("points out a record without Privacy mode among those with it", () => {
  let all = add(newCollection(), record("INC1", {}), { prefs: { privacy: true } });
  const lines = () => summarizeCollection(all.records, 1).checks.map(({ text: line, isFine }) => `${isFine ? "✓" : "⚠"} ${line}`).filter((line) => line.includes("Privacy"));
  assert.deepEqual(lines(), ["✓ Privacy mode on"]);
  all = add(all, record("INC2", {}));
  assert.deepEqual(lines(), ["⚠ Privacy mode is off, in 1 of 2 records", "✓ Privacy mode on, in 1 of 2 records"]);
});

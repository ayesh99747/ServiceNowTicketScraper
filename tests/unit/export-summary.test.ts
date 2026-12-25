import assert from "node:assert/strict";
import { test } from "node:test";
import { type Described, summarize, summarizeChanges } from "../../src/popup/session/export-summary.ts";
import { buildExport } from "../../src/shared/export/export.ts";
import { defaultPreferences, type TablePreferences } from "../../src/shared/preferences.ts";
import type { ActivityEntry, ActivityKind, RecordSnapshot } from "../../src/shared/types.ts";

const entry = (kind: ActivityKind): ActivityEntry => ({ kind, label: kind, author: "Abel", timestamp: "2026-01-01 10:00:00", text: "x", changes: [] });
const record = (kinds: ActivityKind[], more: Partial<RecordSnapshot> = {}): RecordSnapshot => ({
  adapterId: "classic", table: "incident", tableLabel: "Incident", displayValue: "INC1", url: "", warnings: [],
  fields: [{ name: "a", label: "A", section: "", value: "1" }, { name: "b", label: "B", section: "", value: "2" }],
  activity: { present: true, loading: false, unread: 0, entries: kinds.map(entry), warnings: [] },
  ...more,
});
const of = (r: RecordSnapshot, redaction: Described["redaction"] = null, prefs: Partial<TablePreferences> = {}) =>
  summarize({ doc: buildExport(r, { ...defaultPreferences(), ...prefs }, { now: new Date(), boundary: "x", redacted: null }), record: r, redaction, tokens: 10 });
const lines = ({ checks }: ReturnType<typeof of>) => checks.map(({ text, isFine }) => `${isFine ? "✓" : "⚠"} ${text}`);

test("counts what the export holds, by who could see it", () => {
  const { title, counts } = of(record(["comment", "comment", "work_note", "email"], { attachments: [{ name: "a.log", size: "" }] }), null, { attachments: true });
  assert.equal(title, "Incident INC1");
  assert.deepEqual(counts.map(({ count, of }) => `${count} ${of}`), ["2 fields", "2 customer-facing comments", "1 internal work note", "1 email", "1 attachment name"]);
});
test("says what redaction did, and what it did not", () => {
  const r = record(["comment"]);
  assert.deepEqual(lines(of(r)), ["⚠ Redaction is off"]);
  assert.deepEqual(lines(of(r, { replaced: 14, leftIn: 0, looksForAll: true })), ["✓ Redaction enabled", "✓ 14 sensitive values replaced"]);
  assert.deepEqual(lines(of(r, { replaced: 1, leftIn: 1, looksForAll: false })), ["✓ Redaction enabled", "✓ 1 sensitive value replaced", "⚠ 1 sensitive value left in", "⚠ Redaction is not looking for everything it can"]);
  assert.deepEqual(lines(of(r, { replaced: 0, leftIn: 0, looksForAll: true })), ["✓ Redaction enabled, but it found nothing to replace"]);
});
test("points out what is internal or missing, but only if it concerns the export", () => {
  const r = record(["work_note"], { incomplete: true });
  r.fields[0]!.unread = true;
  r.activity.unread = 3;
  assert.deepEqual(lines(of(r)).slice(1), ["⚠ Internal work notes included", "⚠ Record incomplete", "⚠ 1 field not loaded", "⚠ 3 activity entries not loaded"]);
  const without = { activity: { comment: false, work_note: false, field_change: false, email: false, other: false }, exceptions: { a: false }, privacy: true };
  assert.deepEqual(lines(of(r, null, without)).slice(1), ["✓ Privacy mode on", "⚠ Record incomplete"]);
});
test("sums up what is new", () => {
  const { fields, activity } = record(["comment", "comment", "field_change"]);
  assert.deepEqual(summarizeChanges({ fields: fields.slice(1), entries: activity.entries, attachments: [{ name: "a.log", size: "" }] }), ["~ 1 field new or changed", "+ 2 customer-facing comments", "+ 1 field change", "+ 1 attachment name"]);
  assert.deepEqual(summarizeChanges({ fields: [], entries: [], attachments: [] }), []);
});

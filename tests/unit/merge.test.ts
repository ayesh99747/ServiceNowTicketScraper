import assert from "node:assert/strict";
import { test } from "node:test";
import { fillUnread } from "../../src/content/merge.ts";
import type { ExtractedField, RecordSnapshot } from "../../src/shared/types.ts";

const snapshot = (url: string, field: Partial<ExtractedField>): RecordSnapshot => ({
  adapterId: "workspace", table: "incident", tableLabel: "Incident", displayValue: "", url, warnings: [],
  fields: [{ name: "state", label: "State", section: "Main", value: "", ...field }],
  activity: { present: false, loading: false, unread: 0, entries: [], warnings: [] },
});
const valueAfter = (next: RecordSnapshot, previous: RecordSnapshot) => fillUnread(next, previous)!.fields[0]!.value;

test("keeps a value that was scrolled out of view", () => {
  assert.equal(valueAfter(snapshot("a", { unread: true }), snapshot("a", { value: "New" })), "New");
});
test("prefers what is on the page now, even if empty", () => {
  assert.equal(valueAfter(snapshot("a", {}), snapshot("a", { value: "New" })), "");
});
test("never carries a value over to another record, or between unsaved ones", () => {
  assert.equal(valueAfter(snapshot("b", { unread: true }), snapshot("a", { value: "New" })), "");
  assert.equal(valueAfter(snapshot("", { unread: true }), snapshot("", { value: "New" })), "");
});
test("keeps values of one unsaved record, but not of the next", () => {
  const draft = (draftKey: string, field: Partial<ExtractedField>) => ({ ...snapshot("", field), draftKey });
  assert.equal(valueAfter(draft("a", { unread: true }), draft("a", { value: "New" })), "New");
  assert.equal(valueAfter(draft("b", { unread: true }), draft("a", { value: "New" })), "");
});
test("keeps leaving out a password field once it is out of view", () => {
  const previous = { ...snapshot("a", {}), fields: [], withheld: ["state"] };
  assert.deepEqual(fillUnread(snapshot("a", { unread: true }), previous)!.fields, []);
});

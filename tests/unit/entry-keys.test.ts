import assert from "node:assert/strict";
import { test } from "node:test";
import { withKeys } from "../../src/shared/activity/entry-keys.ts";
import type { ActivityEntry } from "../../src/shared/types.ts";

const entry = (text: string, more: Partial<ActivityEntry> = {}): ActivityEntry => ({ kind: "comment", label: "Comments", author: "Abel", timestamp: "2026-01-01 10:00:00", text, changes: [], ...more });
const email = (text: string) => entry(text, { kind: "email", label: "Email" });
const keys = (entries: ActivityEntry[]) => entries.map(({ key }) => key);

test("no two entries share a key, however alike", () => {
  const start = "The same forty characters at the start of both";
  const entries = withKeys([email("To the customer"), email("Internal only"), entry(`${start} A`), entry(`${start} B`), entry("twin"), entry("twin"), entry("x", { id: "1" }), entry("x", { id: "1" })], []);
  assert.equal(new Set(keys(entries)).size, entries.length);
});
test("an entry keeps its key as others come and go, and as more of it loads", () => {
  const first = withKeys([email(""), entry("The start…", { shortened: true }), entry("twin"), entry("twin")], []);
  const second = withKeys([entry("older", { timestamp: "2025-12-01 10:00:00" }), email("Dear Abel"), entry("The start and the end"), entry("twin"), entry("twin")], first);
  assert.deepEqual(keys(second).slice(1), keys(first));
  assert.equal(new Set(keys(second)).size, 5);
  assert.deepEqual(keys(withKeys(second.slice(1), second)), keys(first));
});
test("a relative time that moves on makes no new entry", () => {
  const first = withKeys([entry("a", { timestamp: "1m ago" })], []);
  assert.deepEqual(keys(withKeys([entry("a", { timestamp: "2m ago" })], first)), keys(first));
});
test("gives the same keys when it has to start over, and does not hold the text", () => {
  const entries = [email("Dear Abel, a secret"), entry("twin"), entry("twin")];
  assert.deepEqual(keys(withKeys(entries, [])), keys(withKeys(entries, [])));
  assert.doesNotMatch(keys(withKeys(entries, [])).join(), /secret|Abel|twin/);
});

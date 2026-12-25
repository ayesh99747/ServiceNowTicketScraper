import assert from "node:assert/strict";
import { test } from "node:test";
import { buildHistory, keepEntries } from "../../src/content/adapters/workspace/history.ts";
import type { ActivityEntry } from "../../src/shared/types.ts";

const entry = (day: number, text: string, more: Partial<ActivityEntry> = {}): ActivityEntry => ({
  kind: "work_note", label: "Work notes", author: "Abel", timestamp: `2026-01-${String(day).padStart(2, "0")} 10:00:00`, text, changes: [], ...more,
});
/** Newest first, as on the page. */
const history = (found: ActivityEntry[], stated = 0, unloaded = 0) => buildHistory(found, { stated, listed: found.length + unloaded, unloaded, windowed: false }, false, "");
const texts = ({ entries }: { entries: ActivityEntry[] }) => entries.map(({ text }) => text);

test("adds dropped entries back in order, without repeating those still there", () => {
  const top = history([entry(5, "e"), entry(4, "d"), entry(3, "c")], 5);
  const below = history([entry(3, "c"), entry(2, "b"), entry(1, "a")], 5);
  const merged = keepEntries(below, top, "");
  assert.deepEqual(texts(merged), ["a", "b", "c", "d", "e"]);
  assert.deepEqual([merged.unread, merged.warnings], [0, []]);
  assert.deepEqual(texts(keepEntries(top, merged, "")), ["a", "b", "c", "d", "e"]);
});
test("keeps identical posts apart", () => {
  const twice = history([entry(1, "same"), entry(1, "same")]);
  assert.deepEqual(texts(keepEntries(twice, twice, "")), ["same", "same"]);
  assert.deepEqual(texts(keepEntries(history([entry(1, "same")]), twice, "")), ["same", "same"]);
});
test("replaces a shortened post with the full one, whichever came first", () => {
  const short = history([entry(1, "The start…", { shortened: true })]);
  const full = history([entry(1, "The start and the end")]);
  for (const merged of [keepEntries(full, short, ""), keepEntries(short, full, "")]) {
    assert.deepEqual(texts(merged), ["The start and the end"]);
    assert.deepEqual(merged.warnings, []);
  }
});
test("does not repeat an entry whose relative time moved on", () => {
  assert.deepEqual(texts(keepEntries(history([entry(1, "x", { timestamp: "2m ago" })]), history([entry(1, "x", { timestamp: "1m ago" })]), "")), ["x"]);
});
test("still says how many are missing", () => {
  const merged = keepEntries(history([entry(2, "b")], 5), history([entry(3, "c")], 5), "");
  assert.equal(merged.unread, 3);
  assert.match(merged.warnings[0]!, /^2 of 5 activity entries loaded/);
});
test("remembers that the end was reached, whichever look says so", () => {
  const plain = history([entry(1, "a")]);
  const ended = { ...plain, listing: { ...plain.listing!, reachedEnd: true } };
  for (const merged of [keepEntries(ended, plain, ""), keepEntries(plain, ended, "")]) assert.equal(merged.listing!.reachedEnd, true);
  assert.equal(keepEntries(plain, plain, "").listing!.reachedEnd, false);
});

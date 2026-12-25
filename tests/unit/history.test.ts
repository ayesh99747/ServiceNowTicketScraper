import assert from "node:assert/strict";
import { test } from "node:test";
import { buildHistory, keepEntries } from "../../src/content/adapters/workspace/history.ts";
import type { ActivityEntry } from "../../src/shared/types.ts";

const entry = (day: number, text: string, more: Partial<ActivityEntry> = {}): ActivityEntry => ({
  kind: "work_note", label: "Work notes", author: "Abel", timestamp: `2026-01-${String(day).padStart(2, "0")} 10:00:00`, text, changes: [], ...more,
});
/** Newest first, as on the page. */
const history = (found: ActivityEntry[], stated = 0, unloaded = 0) => buildHistory(found, { stated, listed: found.length + unloaded, unloaded, windowed: false }, false, "");
const windowed = (from: ReturnType<typeof history>) => ({ ...from, listing: { ...from.listing!, windowed: true } });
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
  assert.deepEqual(texts(keepEntries(windowed(history([entry(1, "same")])), twice, "")), ["same", "same"]);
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
test("does not bring back an entry that was edited or removed", () => {
  const edited = keepEntries(history([entry(1, "Corrected")], 1), history([entry(1, "Removed content")], 1), "");
  assert.deepEqual([texts(edited), edited.warnings], [["Corrected"], []]);
  const removed = keepEntries(history([entry(3, "c"), entry(1, "a")], 2), history([entry(3, "c"), entry(2, "b"), entry(1, "a")], 3), "");
  assert.deepEqual([texts(removed), removed.warnings], [["a", "c"], []]);
  const emptied = keepEntries(history([entry(1, "")]), history([entry(1, "Removed content")]), "");
  assert.deepEqual(texts(emptied), [""]);
});
test("in a list that drops entries, keeps only what scrolling explains", () => {
  const before = history([entry(4, "d"), entry(3, "c"), entry(2, "b"), entry(1, "a")]);
  // "b" is gone from between two that are still there. "d" is beyond them, so it may just be out of view.
  assert.deepEqual(texts(keepEntries(windowed(history([entry(3, "c"), entry(1, "a")])), before, "")), ["a", "c", "d"]);
});
test("warns when it holds more than the page says there is", () => {
  const merged = keepEntries(history([entry(1, "a")], 2), history([entry(3, "c"), entry(2, "b")], 2), "");
  assert.equal(merged.entries.length, 3);
  assert.match(merged.warnings[0]!, /^3 entries were collected, but the page now says there are 2/);
  assert.equal(merged.incomplete, true);
});
test("goes by the page's own identifiers where it has them", () => {
  const before = history([entry(2, "old text", { id: "x" }), entry(2, "other", { id: "y" })]);
  assert.deepEqual(texts(keepEntries(windowed(history([entry(2, "new text", { id: "x" })])), before, "")).toSorted(), ["new text", "other"]);
});
test("pairs each post once, whether or not the page gives identifiers", () => {
  const same = (id?: string) => entry(1, "same", id ? { id } : {});
  const both = (now: ActivityEntry[], before: ActivityEntry[]) => texts(keepEntries(windowed(history(now)), history(before), "")).length;
  assert.equal(both([same("x"), same("y")], [same("x"), same("y")]), 2);
  assert.equal(both([same("x")], [same("x"), same("y")]), 2);
  assert.equal(both([same("x"), same()], [same(), same("x")]), 2);
  // One without an identifier may be any of them, but two different identifiers are two posts.
  assert.equal(both([same("x")], [same()]), 1);
  assert.equal(both([same("x")], [same("y")]), 2);
});
test("stays quick when a thousand entries share an author and a minute", () => {
  const many = (word: string) => history(Array.from({ length: 1000 }, (_, i) => entry(1, `${word} ${i}`)));
  const [before, now] = [many("before"), many("now")];
  const start = performance.now();
  keepEntries(now, before, "");
  // Comparing all with all took over half a second.
  assert.ok(performance.now() - start < 150);
});

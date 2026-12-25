import assert from "node:assert/strict";
import { test } from "node:test";
import { loadProgress } from "../../src/shared/activity/load-progress.ts";
import type { ActivityHistory, RecordSnapshot } from "../../src/shared/types.ts";

const record = (loaded: number, unread: number, activity: Partial<ActivityHistory> & { count?: number } = {}): RecordSnapshot => ({
  adapterId: "workspace",
  table: "incident",
  tableLabel: "Incident",
  displayValue: "INC1",
  url: "",
  fields: Array.from({ length: loaded + unread }, (_, i) => ({ name: `f${i}`, label: "", section: "", value: "", ...(i >= loaded && { unread: true }) })),
  activity: { present: true, loading: false, unread: 0, warnings: [], entries: Array.from({ length: activity.count ?? 0 }, () => ({ kind: "comment" as const, label: "", author: "", timestamp: "", text: "", changes: [] })), ...activity },
  warnings: [],
});
const listing = { stated: 0, listed: 4, unloaded: 0, windowed: true };

test("counts fields and entries together", () => {
  assert.deepEqual(loadProgress(record(48, 4, { count: 76, unread: 52 })), { fields: { loaded: 48, total: 52 }, activity: { loaded: 76, total: 128 }, percent: 68 });
});
test("does not say 100% while anything is missing", () => {
  assert.equal(loadProgress(record(999, 1)).percent, 99);
  assert.equal(loadProgress(record(5, 0, { count: 5 })).percent, 100);
});
test("gives no percentage without a total to measure by", () => {
  const { activity, percent } = loadProgress(record(3, 0, { count: 4, listing }));
  assert.deepEqual([activity, percent], [{ loaded: 4, total: null }, null]);
  assert.equal(loadProgress(record(3, 0, { count: 30, listing: { ...listing, reachedEnd: true } })).percent, 100);
});
test("leaves activity out when the page has none", () => {
  assert.deepEqual(loadProgress(record(1, 1, { present: false })), { fields: { loaded: 1, total: 2 }, activity: null, percent: 50 });
});

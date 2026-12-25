import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTimestamp, resolveChronology } from "../../src/shared/activity/chronology.ts";

const order = (...timestamps: string[]) => resolveChronology(timestamps);

test("reverses a newest-first page", () => {
  assert.deepEqual(order("2026-03-02 10:00:00", "2026-03-01 10:00:00"), { order: [1, 0], certain: true, format: "ymd" });
});
test("keeps an oldest-first page", () => {
  assert.deepEqual(order("2026-03-01 10:00:00", "2026-03-02 10:00:00"), { order: [0, 1], certain: true, format: "ymd" });
});
test("tells day-first from month-first by the direction of the list", () => {
  assert.equal(order("13/04/2026 09:00", "02/04/2026 09:00").format, "dmy");
  assert.equal(order("04/13/2026 09:00", "04/02/2026 09:00").format, "mdy");
});
test("admits uncertainty when day-first and month-first disagree", () => {
  // Day-first this falls (3 Apr, 4 Mar); month-first it rises (4 Mar, 3 Apr).
  assert.deepEqual(order("03/04/2026 09:00", "04/03/2026 09:00"), { order: [1, 0], certain: false, format: null });
});
test("does not name a format when two fit", () => {
  assert.deepEqual(order("02/02/2026 10:00", "01/01/2026 10:00"), { order: [1, 0], certain: true, format: null });
});
test("sorts a page that is in no single direction", () => {
  assert.deepEqual(order("2026-03-02", "2026-03-03", "2026-03-01").order, [2, 0, 1]);
});
test("keeps page order for entries with equal timestamps", () => {
  assert.deepEqual(order("2026-03-01 10:00", "2026-03-01 10:00", "2026-03-01 09:00").order, [2, 1, 0]);
});
test("falls back to newest first for unreadable dates", () => {
  assert.deepEqual(order("2h ago", "3d ago"), { order: [1, 0], certain: false, format: null });
});
test("reads 12-hour times and rejects impossible dates", () => {
  assert.equal(parseTimestamp("03-01-2026 12:05:00 AM", "mdy"), Date.UTC(2026, 2, 1, 0, 5));
  assert.equal(parseTimestamp("03-01-2026 01:05 PM", "mdy"), Date.UTC(2026, 2, 1, 13, 5));
  assert.equal(parseTimestamp("31/02/2026", "dmy"), null);
});

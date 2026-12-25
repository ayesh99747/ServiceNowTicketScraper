import assert from "node:assert/strict";
import { test } from "node:test";
import { entryKey, isAutomated, type Narrowing, noNarrowing, selectEntries } from "../../src/shared/activity-filter.ts";
import { readDates } from "../../src/shared/chronology.ts";
import { buildExport } from "../../src/shared/export.ts";
import { renderJson } from "../../src/shared/json.ts";
import { renderMarkdown } from "../../src/shared/markdown.ts";
import { type ActivityFilter, defaultPreferences, noFilter, type TablePreferences } from "../../src/shared/preferences.ts";
import { addPresets } from "../../src/shared/preset-files.ts";
import { applyPreset, capture, differs, parsePreset } from "../../src/shared/presets.ts";
import type { ActivityEntry, RecordSnapshot } from "../../src/shared/types.ts";

const now = new Date(2026, 11, 25, 12, 0);
const entry = (text: string, more: Partial<ActivityEntry> = {}): ActivityEntry => ({ kind: "work_note", label: "Work notes", author: "Beth", timestamp: "2026-12-24 10:00:00", text, changes: [], ...more });
const reassigned = (timestamp: string, field = "Assigned to") => entry("", { kind: "field_change", author: "System", timestamp, changes: [{ field, change: "Beth was Fred" }] });
const record = (entries: ActivityEntry[], fields: Record<string, [string, string]> = { caller_id: ["Caller", "Abel Tuter"] }): RecordSnapshot => ({
  adapterId: "classic",
  table: "incident",
  tableLabel: "Incident",
  displayValue: "INC1",
  url: "https://instance.test/1",
  fields: Object.entries(fields).map(([name, [label, value]]) => ({ name, label, value, section: "Main" })),
  activity: { present: true, loading: false, unread: 0, warnings: [], entries },
  warnings: [],
});
const prefs = (filter: Partial<ActivityFilter> = {}, more: Partial<TablePreferences> = {}): TablePreferences => ({ ...defaultPreferences(), activityFilter: { ...noFilter(), ...filter }, ...more });
const pick = (of: RecordSnapshot, filter: Partial<ActivityFilter> = {}, narrowing: Partial<Narrowing> = {}, more: Partial<TablePreferences> = {}) => {
  const selection = selectEntries(of, prefs(filter, more), { ...noNarrowing(), ...narrowing }, now);
  return { ...selection, positions: [...selection.chosen].toSorted((a, b) => a - b) };
};

test("keeps everything until a filter is set", () => {
  assert.deepEqual(pick(record([entry("a"), entry("b")])), { candidates: [0, 1], chosen: new Set([0, 1]), positions: [0, 1], applied: [], notes: [] });
});

test("goes by the dates as shown, in any format", () => {
  const cases: [string, string, string][] = [
    ["2026-12-01 10:00:00", "2026-12-20 10:00:00", "2026-12-25 11:00:00"],
    ["01/12/2026 10:00", "20/12/2026 10:00", "25/12/2026 11:00"],
    ["12/01/2026 10:00 AM", "12/20/2026 10:00 AM", "12/25/2026 11:00 AM"],
    ["1 Dec 2026 10:00", "20 Dec 2026 10:00", "25 Dec 2026 11:00"],
  ];
  for (const times of cases) {
    const history = record(times.map((timestamp) => entry(timestamp, { timestamp })));
    assert.deepEqual(pick(history, { since: "7d" }).positions, [1, 2], times[0]);
    assert.deepEqual(pick(history, { since: "1d" }).positions, [2], times[0]);
    assert.deepEqual(pick(history, { since: "30d" }).positions, [0, 1, 2], times[0]);
  }
});
test("knows a date is not in the future, and otherwise does not guess", () => {
  // The second would be 12 November or 11 December, and the first 5 January or 1 May.
  assert.deepEqual(readDates(["11/12/2026"], now), null);
  assert.deepEqual(readDates(["01/02/2027", "02/01/2027"], now), null);
  assert.deepEqual(readDates(["12/11/2026", "11/12/2026"], now), [Date.UTC(2026, 10, 12), Date.UTC(2026, 11, 11)]);
  assert.deepEqual(readDates(["06/05/2026"], new Date(2026, 4, 20)), [Date.UTC(2026, 4, 6)]);
  const unclear = pick(record([entry("x", { timestamp: "11/12/2026" })]), { since: "1d" });
  assert.deepEqual([unclear.positions, unclear.applied], [[0], []]);
  assert.match(unclear.notes[0]!, /more than one way/);
});
test("keeps entries that have no date, and says so", () => {
  const { positions, notes } = pick(record([entry("old", { timestamp: "2026-01-01 10:00" }), entry("?", { timestamp: "2h ago" }), entry("new")]), { since: "7d" });
  assert.deepEqual(positions, [1, 2]);
  assert.deepEqual(notes, ["1 entry has no readable date and is not left out by the date range."]);
});

test("starts from the last reassignment, by either interface and in any language", () => {
  const history = [reassigned("2026-12-01"), entry("a"), reassigned("2026-12-02", "Zugewiesen an"), entry("b")];
  assert.deepEqual(pick(record(history), { since: "reassigned" }).positions, [0, 1, 2, 3]);
  assert.deepEqual(pick(record(history, { assigned_to: ["Zugewiesen an", "Beth"] }), { since: "reassigned" }).positions, [2, 3]);
  const workspace = [entry("a"), entry("Assignment group: Network was Desk", { kind: "field_change" }), entry("b"), entry("Assigned to my colleague")];
  assert.deepEqual(pick(record(workspace), { since: "reassigned" }).positions, [1, 2, 3]);
  // Even if field changes themselves are not wanted.
  const { activity } = defaultPreferences();
  assert.deepEqual(pick(record(workspace), { since: "reassigned" }, {}, { activity: { ...activity, field_change: false } }).positions, [2, 3]);
  const none = pick(record([entry("a")]), { since: "reassigned" });
  assert.deepEqual([none.positions, none.applied], [[0], []]);
  assert.match(none.notes[0]!, /No reassignment/);
});
test("starts from the customer's last comment", () => {
  const history = [entry("Help", { kind: "comment", author: "Abel Tuter" }), entry("Reply", { kind: "comment" }), entry("Still broken", { kind: "comment", author: "abel  tuter" }), entry("Note", { author: "Abel Tuter" })];
  assert.deepEqual(pick(record(history), { since: "customer" }).positions, [2, 3]);
  assert.match(pick(record(history, {}), { since: "customer" }).notes[0]!, /does not show who the customer is/);
  assert.match(pick(record([entry("x")]), { since: "customer" }).notes[0]!, /No comment from the customer/);
});

test("filters by author, by any of the keywords, and by attachments", () => {
  const history = record([entry("VPN  down", { author: "Abel" }), entry("Timeout again"), entry("Fine", { files: true }), reassigned("2026-12-24")]);
  assert.deepEqual(pick(history, {}, { author: "Beth" }).positions, [1, 2]);
  assert.deepEqual(pick(history, {}, { keywords: "vpn down, TIMEOUT, " }).positions, [0, 1]);
  assert.deepEqual(pick(history, {}, { keywords: "assigned" }).positions, [3]);
  assert.deepEqual(pick(history, {}, { keywords: " , " }).applied, []);
  assert.deepEqual(pick(history, { onlyWithFiles: true }).positions, [2]);
});
test("does not search field changes that were left out of a comment", () => {
  const history = record([entry("Hello", { changes: [{ field: "Salary", change: "9000" }] })]);
  const { activity } = defaultPreferences();
  assert.deepEqual(pick(history, {}, { keywords: "salary" }, { activity: { ...activity, field_change: false } }).positions, []);
});

test("takes only names no person has for automated", () => {
  for (const author of ["System", "Virtual Agent", "svc.monitor", "Azure Integration", "MID Server prod"]) assert.equal(isAutomated(entry("x", { author })), true, author);
  for (const author of ["System Administrator", "Abel Tuter", "Peter Bot", "", "Systema Jones"]) assert.equal(isAutomated(entry("x", { author })), false, author);
});
test("keeps the latest of what a machine repeats, and is stricter with people", () => {
  const auto = (text: string) => entry(text, { author: "System" });
  const history = record([auto("Disk at 91%"), auto("Disk at 95%"), entry("Called 100"), entry("Called 200"), entry("Any news?"), entry("Any  news?"), auto("Disk at 97%"), entry("Any news?", { author: "Abel" })]);
  assert.deepEqual(pick(history, { hideRepeats: true }).positions, [2, 3, 5, 6, 7]);
});

test("limits what the other filters left", () => {
  const history = record([entry("a"), entry("b"), entry("c", { author: "System" }), entry("d", { author: "System" })]);
  assert.deepEqual(pick(history, { limit: 5 }).positions, [0, 1, 2, 3]);
  const many = record(Array.from({ length: 12 }, (_, i) => entry(`n${i}`, { author: i > 8 ? "System" : "Beth" })));
  assert.deepEqual(pick(many, { limit: 5, hideAutomated: true }).positions, [4, 5, 6, 7, 8]);
});
test("lets a single choice win over the filters, but not over the type or privacy mode", () => {
  const history = record([entry("a", { timestamp: "2026-01-01" }), entry("b"), reassigned("2026-12-24")]);
  const picks = new Map(history.activity.entries.map((of, i) => [entryKey(of), i !== 1]));
  assert.deepEqual(pick(history, { since: "7d" }, { picks }).positions, [0, 2]);
  assert.deepEqual(pick(history, { since: "7d" }, { picks }, { privacy: true }).positions, [0]);
  assert.deepEqual(pick(history, {}, { picks: new Map([["gone", true]]) }).applied, []);
});
test("recognises an entry once more of it was read", () => {
  const start = "This is the beginning of a rather long note";
  assert.equal(entryKey(entry(`${start}…`, { shortened: true })), entryKey(entry(`${start} and this is the rest`)));
  assert.equal(entryKey(entry("", { kind: "email" })), entryKey(entry("Dear Abel", { kind: "email" })));
});

test("the export says it was filtered, without the name or words used", () => {
  const history = record([entry("vpn", { timestamp: "2026-01-01" }), entry("vpn secret"), entry("other")]);
  const chosen = prefs({ since: "7d", limit: 5 });
  const selection = selectEntries(history, chosen, { ...noNarrowing(), author: "Beth", keywords: "secret" }, now);
  const doc = buildExport(history, chosen, { now, boundary: "x", redacted: null, selection });
  const markdown = renderMarkdown(doc);
  assert.match(markdown, /- Activity included: 1 of 3 \(2 left out by choice\)\n- Activity filter: Last 7 days, One author, Entries with certain keywords, Latest 5 entries\n/);
  assert.deepEqual(JSON.parse(renderJson(doc)).export.activity.filters, doc.activityFilters);
  assert.doesNotMatch(renderMarkdown(buildExport(history, prefs(), { now, boundary: "x", redacted: null })), /Activity filter/);
  // Without a selection the saved filters still count.
  assert.equal(buildExport(history, prefs({ limit: 5, since: "7d" }), { now, boundary: "x", redacted: null }).entries.length, 2);
});

test("presets keep the filters, and older ones have none", () => {
  const choices = capture(prefs({ since: "customer", limit: 20 }), []);
  const preset = { id: "A", name: "A", ...choices };
  assert.deepEqual(applyPreset(preset).activityFilter, { ...noFilter(), since: "customer", limit: 20 });
  assert.equal(differs(applyPreset(preset), preset, []), false);
  assert.equal(differs(prefs({ since: "customer" }), preset, []), true);
  const { activityFilter: _, ...old } = preset;
  assert.deepEqual(applyPreset(old).activityFilter, noFilter());
  assert.equal(addPresets([preset], [{ table: "incident", name: "A", choices: old }]).length, 2);
  const read = (activityFilter: unknown) => parsePreset({ table: "incident", name: "A", activityFilter })!.choices.activityFilter;
  assert.deepEqual(read({ since: "7d", limit: 10, hideRepeats: true }), { ...noFilter(), since: "7d", limit: 10, hideRepeats: true });
  for (const bad of [null, "x", { since: "toString", limit: -3, hideAutomated: "yes" }]) assert.deepEqual(read(bad), noFilter());
});

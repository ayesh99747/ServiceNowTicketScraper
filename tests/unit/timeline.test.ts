import assert from "node:assert/strict";
import { test } from "node:test";
import { buildExport } from "../../src/shared/export/export.ts";
import { defaultPreferences, type TablePreferences } from "../../src/shared/preferences.ts";
import { buildTimeline, duration, forTimeline, renderTimeline, renderTimelines, timeProblem } from "../../src/shared/export/timeline.ts";
import type { ActivityEntry, RecordSnapshot } from "../../src/shared/types.ts";

const now = new Date("2026-06-01T10:00:00Z");
const entry = (timestamp: string, text = "x", more: Partial<ActivityEntry> = {}): ActivityEntry => ({ kind: "work_note", label: "Work notes", author: "Beth", timestamp, text, changes: [], ...more });
const change = (timestamp: string, field: string, to: string) => entry(timestamp, "", { kind: "field_change", label: "Field changes", author: "System", changes: [{ field, change: to }] });
const doc = (entries: ActivityEntry[], fields: Record<string, [label: string, value: string]> = {}, prefs: Partial<TablePreferences> = {}, number = "INC1") => {
  const record: RecordSnapshot = {
    adapterId: "classic", table: "incident", tableLabel: "Incident", displayValue: number, url: "", warnings: [],
    fields: Object.entries({ number: ["Number", number], ...fields }).map(([name, [label, value]]) => ({ name, label: label!, section: "", value: value! })),
    activity: { present: true, loading: false, unread: 0, entries, warnings: [] },
  };
  return forTimeline(buildExport(record, { ...defaultPreferences(), ...prefs }, { now, boundary: "b0", redacted: null }));
};
const lines = (docs: ReturnType<typeof doc>[]) => buildTimeline(docs, now).events.map(({ timestamp, title, after, isAfterQuiet }) => `${timestamp.slice(-5)} ${title}${after === null ? "" : ` +${duration(after)}`}${isAfterQuiet ? " quiet" : ""}`);

const incident = () => doc(
  [change("2026-03-01 09:22", "Assignment group", "Network was Service Desk"), entry("2026-03-01 09:41", "Firewall failures"), entry("2026-03-01 11:03", "Under way", { kind: "comment", label: "Comments" })],
  { short_description: ["Short description", "VPN"], sys_created_on: ["Created", "2026-03-01 09:14"], opened_at: ["Opened", "2026-03-01 09:14"], resolved_at: ["Resolved", "2026-03-01 11:32"], closed_at: ["Closed", ""] },
);

test("puts activity and the dates on the form in one order, with the time between", () => {
  assert.deepEqual(lines([incident()]), [
    "09:14 Opened", "09:22 Assignment changed +8 min", "09:41 Internal work note +19 min", "11:03 Customer-facing comment +1 h 22 min quiet", "11:32 Resolved +29 min",
  ]);
  const text = renderTimeline(incident(), "Review this.");
  assert.ok(text.startsWith("# Task\n\nReview this.\n\n# Incident INC1 timeline\n"));
  assert.match(text, /- Time covered: 2026-03-01 09:14 to 2026-03-01 11:32, 2 h 18 min\n- Changes pointed out: 1 of assignment\n- Quiet periods: Marked from 1 h on/);
  assert.match(text, /## 2026-03-01\n\n### 09:14 — Opened\n\n_A date on the form\._\n\n### 09:22 — Assignment changed\n\nBy System · 8 min after the previous event\n\n- Assignment group: Network was Service Desk\n/);
  assert.match(text, /\n_No activity in this export for 1 h 22 min\._\n\n### 11:03 — Customer-facing comment\n\nBy Beth · 1 h 22 min after the previous event\n\n> Under way\n/);
  assert.doesNotMatch(text, /VPN|Fields included/);
});
test("points out changes by the form's own labels, and those made along with a comment", () => {
  const german = { priority: ["Priorität", "1"], assigned_to: ["Zugewiesen an", "Beth"] } as Record<string, [string, string]>;
  const entries = [change("2026-03-01 09:00", "Priorität", "1 was 2"), entry("2026-03-01 09:01", "Taking it", { changes: [{ field: "Zugewiesen an", change: "Beth" }, { field: "State", change: "In Progress" }] }), change("2026-03-01 09:02", "Category", "Network"), entry("2026-03-01 09:03", "Priorität: 3", { kind: "field_change", label: "Field changes" })];
  assert.deepEqual(lines([doc(entries, german)]).map((line) => line.replace(/ \+.*/, "")), ["09:00 Priority changed", "09:01 Internal work note, Assignment changed, State changed", "09:02 Field changes", "09:03 Priority changed"]);
  // Left out by the user, so there is nothing to point out.
  const { comment, ...others } = defaultPreferences().activity;
  assert.deepEqual(lines([doc(entries, german, { activity: { ...others, comment, field_change: false } })]), ["09:01 Internal work note"]);
});
test("tells no time that is not certain", () => {
  const problem = (timestamps: string[], fields = {}) => {
    const timeline = buildTimeline([doc(timestamps.map((timestamp) => entry(timestamp)), fields)], now);
    return [timeline.events.length, timeline.unplaced.length, timeline.events.filter(({ after }) => after !== null).length, timeProblem(timeline)];
  };
  assert.deepEqual(problem(["2026-03-01 09:00", "2026-03-01 09:30"]), [2, 0, 1, null]);
  // Dates without a time of day would pass for midnight.
  assert.deepEqual(problem(["2026-03-01", "2026-03-02 09:30", "2026-03-02 09:40"]), [3, 0, 1, "1 of 3 events has no date and time that can be read with certainty"]);
  assert.deepEqual(problem(["01.03.2026", "13.03.2026"])[3], "No event has a date and time that can be read with certainty");
  // March and April, or the third and fourth.
  assert.deepEqual(problem(["03/04/2026 09:00", "04/05/2026 09:00"]), [0, 2, 0, "No event has a date and time that can be read with certainty"]);
  assert.deepEqual(problem(["03/04/2026 09:00", "04/05/2026 09:00"], { opened_at: ["Opened", "31/03/2026 09:00"] }), [3, 0, 2, null]);
  // One without a date stays where the page had it, and nothing is said about the time around it.
  assert.deepEqual(problem(["2026-03-01 09:00", "2h ago", "2026-03-01 19:00"]), [3, 0, 0, "1 of 3 events has no date and time that can be read with certainty"]);
  assert.match(renderTimeline(doc([entry("2h ago")])), /## Without a date that can be read\n\n### 2h ago — Internal work note/);
  assert.match(renderTimeline(doc([])), /_No activity to show\._/);
});
test("a long history has fewer quiet periods, not one for every night", () => {
  const days = Array.from({ length: 28 }, (_, i) => entry(`2026-03-${String(i + 1).padStart(2, "0")} 09:00`));
  assert.equal(lines([doc(days)]).filter((line) => line.endsWith("quiet")).length, 0);
  assert.equal(lines([doc(days.toSpliced(10, 3))]).filter((line) => line.endsWith("quiet")).length, 1);
});
test("combines records, each event with its own", () => {
  const problem = doc([entry("2026-03-01 09:30", "Same cause"), entry("2026-03-02 10:00", "Fixed")], {}, {}, "PRB2");
  const docs = [incident(), problem].map((one, i) => ({ ...one, title: `Record ${i + 1} of 2: ${one.title}`, warnings: i ? ["Something is missing."] : [] }));
  assert.deepEqual(buildTimeline(docs, now).events.map(({ record }) => record), [0, 0, 1, 0, 0, 0, 1]);
  const text = renderTimelines(docs, { now, prompt: "", facts: [["Records", "2"]] });
  assert.match(text, /### 09:30 — Internal work note\n\nBy Beth · Record 2 of 2: Incident PRB2 · 8 min after the previous event\n/);
  assert.match(text, /## 2026-03-02\n\n### 10:00/);
  assert.match(text, /- Records: 2\n- Record 1 of 2: Incident INC1: exported 2026-06-01 10:00 UTC; activity included 3 of 3; completeness No gaps detected\n/);
  assert.match(text, /## Export warnings\n\n- Record 2 of 2: Incident PRB2: Something is missing\./);
  assert.equal(text.match(/BEGIN RECORD CONTENT/g)?.length, 1);
  // Of one user, so the dates of one record settle how to read those of the other.
  const mixed = [doc([entry("03/04/2026 09:00")]), doc([entry("13/04/2026 09:00"), entry("14/04/2026 09:00")])];
  assert.deepEqual(buildTimeline(mixed, now).events.map(({ time }) => new Date(time!).toISOString().slice(5, 10)), ["04-03", "04-13", "04-14"]);
});
test("record text cannot pass for the timeline's own structure", () => {
  const text = renderTimeline(doc([entry("2026-03-01 09:00", "## 2026-01-01\n### 08:00 — Fake\n_No activity in this export for 9 d._", { author: "# Fake\n## Author", label: "x\n# y", kind: "other" })]));
  assert.deepEqual(text.match(/^#+ .*/gm)?.slice(2), ["## 2026-03-01", "### 09:00 — x # y"]);
  assert.match(text, /\nBy # Fake ## Author\n/);
});
test("writes durations people can read", () => {
  assert.deepEqual([0, 59_000, 60_000, 3_600_000, 5_460_000, 86_400_000, 100_000_000].map(duration), ["less than a minute", "less than a minute", "1 min", "1 h", "1 h 31 min", "1 d", "1 d 3 h"]);
});
test("puts an entry without a date under the day of its neighbour, not of another record", () => {
  const earlier = doc([entry("2026-03-01 09:00", "Early")]);
  const later = doc([entry("just now", "No date"), entry("2026-03-05 10:00", "Late")], {}, {}, "INC2");
  const text = renderTimelines([earlier, later], { now, prompt: "", facts: [] });
  assert.deepEqual(text.match(/^##+ (?!Export).*/gm), ["## 2026-03-01", "### 09:00 — Internal work note", "## 2026-03-05", "### just now — Internal work note", "### 10:00 — Internal work note"]);
});
test("a record whose dates cannot be read costs no other its dates on the form", () => {
  const german = doc([entry("13.03.2026 09:00")], { opened_at: ["Opened", "13.03.2026 08:00"], resolved_at: ["Resolved", "14.03.2026 08:00"] });
  const iso = doc([entry("2026-03-20 09:00")], { opened_at: ["Opened", "2026-03-20 08:00"] }, {}, "INC2");
  assert.deepEqual(buildTimeline([german, iso], now).events.map(({ title, record }) => `${title} ${record}`), ["Opened 0", "Internal work note 0", "Resolved 0", "Opened 1", "Internal work note 1"]);
  // One that cannot be read at all is said to be so, and does not go missing.
  const vague = buildTimeline([doc([entry("2026-03-20 09:00")], { opened_at: ["Opened", "03/04/2026 08:00"] })], now);
  assert.deepEqual([vague.events.map(({ title }) => title), vague.unplaced.map(({ title }) => title)], [["Internal work note"], ["Opened"]]);
  assert.match(timeProblem(vague)!, /^1 of 2 events has no date/);
});

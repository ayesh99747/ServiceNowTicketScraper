import assert from "node:assert/strict";
import { test } from "node:test";
import { RecordSession, type TableSettings } from "../../src/popup/session/record-session.ts";
import { noNarrowing, selectEntries } from "../../src/shared/activity/activity-filter.ts";
import { buildExport, describeExport } from "../../src/shared/export/export.ts";
import { renderJson } from "../../src/shared/export/json.ts";
import { changesSince, isOf, type LastExport, markOf, remember, type Scope } from "../../src/shared/export/last-export.ts";
import { defaultPreferences, type TablePreferences } from "../../src/shared/preferences.ts";
import { defaultRedaction, noPolicy, redactRecord } from "../../src/shared/privacy/redact.ts";
import type { ActivityEntry, RecordSnapshot } from "../../src/shared/types.ts";

const comment = (text: string, more: Partial<ActivityEntry> = {}): ActivityEntry => ({ kind: "comment", label: "Comments", author: "Abel", timestamp: "2026-01-01 10:00:00", text, changes: [], ...more });
const record = (fields: Record<string, string>, entries: ActivityEntry[] = [], more: Partial<RecordSnapshot> = {}): RecordSnapshot => ({
  adapterId: "classic", table: "incident", tableLabel: "Incident", displayValue: "INC1", url: "https://dev1.example.com/1", warnings: [],
  fields: Object.entries(fields).map(([name, value]) => ({ name, label: name, section: "", value })),
  activity: { present: true, loading: false, unread: 0, entries, warnings: [] },
  ...more,
});
const at = new Date("2026-01-02T10:00:00Z");
const select = (r: RecordSnapshot, prefs: TablePreferences) => selectEntries(r, prefs, noNarrowing(), at);
const sent = (r: RecordSnapshot, { scope = "all" as Scope, before = null as LastExport | null, prefs = defaultPreferences(), findings = [] as Parameters<typeof remember>[0]["findings"] } = {}) =>
  remember({ record: r, identity: "id", prefs, selection: select(r, prefs), scope, findings, at }, before);
const doc = (r: RecordSnapshot, last: LastExport, scope: "changes" | "activity" | "fields" = "changes", prefs = defaultPreferences()) =>
  buildExport(r, prefs, { now: at, boundary: "x", redacted: null, selection: select(r, prefs), changes: changesSince(last, scope, r, prefs) });
const holds = ({ fields, entries, attachments }: ReturnType<typeof doc>) => [fields.map(({ name, value }) => `${name}=${value}`), entries.map(({ text }) => text), attachments.map(({ name }) => name)];

test("exports only what is new or changed, a cleared field included", () => {
  const last = sent(record({ state: "New", owner: "Beth", number: "1" }, [comment("First")]));
  const now = record({ state: "In Progress", owner: "", number: "1" }, [comment("First"), comment("Second")]);
  assert.deepEqual(holds(doc(now, last)), [["state=In Progress", "owner="], ["Second"], []]);
  assert.deepEqual(holds(doc(now, last, "activity")), [[], ["Second"], []]);
  assert.deepEqual(holds(doc(now, last, "fields")), [["state=In Progress", "owner="], [], []]);
  assert.deepEqual(holds(doc(record({ state: "New", owner: "Beth", number: "1" }, [comment("First")]), last)), [[], [], []]);
});
test("tells the reader that this is only a part, and why the rest is missing", () => {
  const last = sent(record({ a: "1", b: "2", c: "3" }, [comment("First")]));
  const now = record({ a: "1", b: "x", c: "3" }, [comment("First"), comment("Second")]);
  now.fields[2]!.unread = true;
  const facts = Object.fromEntries(describeExport(doc(now, last)));
  assert.equal(facts["Scope"], "Only what is new or changed since the export of 2026-01-02 10:00 UTC. The rest was left out on purpose");
  assert.equal(facts["Fields included"], "1 of 3 (1 not changed, 1 not loaded)");
  assert.equal(facts["Activity included"], "1 of 2 (1 exported before)");
  assert.match(doc(now, last).warnings.join(), /1 selected field has not been loaded/); // It may have changed.
  assert.doesNotMatch(doc(now, last, "activity").warnings.join(), /not been loaded/);
  const { export: info } = JSON.parse(renderJson(doc(now, last, "fields")));
  assert.deepEqual([info.since.includes, info.since.exportedAt, info.fields.unchanged], ["changed_fields", at.toISOString(), 1]);
  assert.equal(Object.fromEntries(describeExport(buildExport(now, defaultPreferences(), { now: at, boundary: "x", redacted: null })))["Scope"], undefined);
});
test("counts as new what was left out the last time, and what loaded since", () => {
  const prefs = { ...defaultPreferences(), exceptions: { b: false }, activity: { ...defaultPreferences().activity, comment: false } };
  const r = record({ a: "1", b: "2" }, [comment("Left out")]);
  assert.deepEqual(holds(doc(r, sent(r, { prefs }))), [["b=2"], ["Left out"], []]);
  const short = record({}, [comment("The start…", { shortened: true })]);
  assert.deepEqual(holds(doc(record({}, [comment("The start and the end")]), sent(short))), [[], ["The start and the end"], []]);
});
test("two entries that say the same are two, and a relative time is no change", () => {
  const last = sent(record({}, [comment("Any news?", { timestamp: "1h ago" })]));
  assert.deepEqual(holds(doc(record({}, [comment("Any news?", { timestamp: "2h ago" })]), last))[1], []);
  assert.deepEqual(holds(doc(record({}, [comment("Any news?", { timestamp: "2h ago" }), comment("Any news?", { timestamp: "1m ago" })]), last))[1], ["Any news?"]);
});
test("adds up exports of parts, and starts anew with the entire record", () => {
  const first = sent(record({ a: "1" }, [comment("One")]));
  const now = record({ a: "2" }, [comment("One"), comment("Two")]);
  const activity = sent(now, { scope: "activity", before: first });
  assert.deepEqual(holds(doc(now, activity)), [["a=2"], [], []]);
  assert.deepEqual(holds(doc(now, sent(now, { scope: "fields", before: activity }))), [[], [], []]);
  const prefs = { ...defaultPreferences(), exceptions: { a: false } };
  assert.deepEqual(holds(doc(now, sent(now, { prefs, before: activity }))), [["a=2"], [], []]);
});
test("compares attachment names if they are included", () => {
  const prefs = { ...defaultPreferences(), attachments: true };
  const last = sent(record({}, [], { attachments: [{ name: "a.log", size: "" }] }), { prefs });
  const now = record({}, [], { attachments: [{ name: "a.log", size: "" }, { name: "b.log", size: "" }] });
  assert.deepEqual(holds(doc(now, last, "changes", prefs))[2], ["b.log"]);
  assert.deepEqual(holds(doc(now, last, "fields", prefs))[2], []);
});
test("holds no text of the record, and belongs to one record only", () => {
  const last = sent(record({ state: "Confidential" }, [comment("Secret by Beth", { author: "Beth" })]), { findings: [{ key: "email:beth@example.com", kind: "email", text: "beth@example.com", token: "[EMAIL_1]", kept: false }] });
  assert.doesNotMatch(JSON.stringify(last), /confidential|secret|beth|example/i);
  assert.deepEqual([isOf(last, "id"), isOf(last, "other")], [true, false]);
});
test("a placeholder means the same in the next export", () => {
  const redact = (r: RecordSnapshot, last: LastExport | null = null) => redactRecord(r, { ...defaultRedaction(), enabled: true }, new Set(), new Set(), undefined, last);
  const before = record({ caller: "abel@example.com" }, [comment("Ask beth@example.com")]);
  const last = sent(before, { findings: redact(before).findings });
  // On its own this would number them the other way round.
  const now = record({ caller: "carl@example.com" }, [comment("Ask beth@example.com"), comment("abel@example.com replied to dora@example.com")]);
  const { record: out } = redact(now, last);
  assert.deepEqual([out.fields[0]!.value, ...out.activity.entries.map(({ text }) => text)], ["[EMAIL_3]", "Ask [EMAIL_2]", "[EMAIL_1] replied to [EMAIL_4]"]);
});

test("changes stay on show after they were exported, until the record changes", async () => {
  const on = { instance: "dev1", documentId: "d" };
  const settings: TableSettings = { prefs: defaultPreferences(), presets: [], pinned: new Set(), redaction: defaultRedaction(), sensitiveFields: new Set(), policy: noPolicy() };
  const session = new RecordSession();
  const shown = () => holds(doc(session.current!.record, session.last!, session.scope as "changes"))[1];
  const exportIt = () => {
    const { record: r, prefs } = session.current!;
    session.exportedAs({ ...remember({ record: r, identity: session.recordId, prefs, selection: select(r, prefs), scope: session.scope, findings: [], at }, session.latest) }, session.scope);
  };
  session.receive(record({ a: "1" }, [comment("One")]), on);
  await session.load(async () => settings);
  session.scope = "changes";
  assert.equal(session.scope, "all"); // Nothing to compare with yet.
  exportIt();
  session.scope = "changes";
  session.receive(record({ a: "1" }, [comment("One"), comment("Two")]), on);
  assert.deepEqual(shown(), ["Two"]);
  exportIt();
  session.receive(record({ a: "1" }, [comment("One"), comment("Two")]), on);
  assert.deepEqual(shown(), ["Two"]);
  session.receive(record({ a: "1" }, [comment("One"), comment("Two"), comment("Three")]), on);
  assert.deepEqual(shown(), ["Three"]);
  // Another record has none, and coming back from it starts with the entire record.
  session.receive(record({ a: "1" }, [], { url: "https://dev1.example.com/2" }), on);
  assert.deepEqual([session.last, session.scope], [null, "all"]);
  session.receive(record({ a: "1" }), { ...on, documentId: "reloaded" });
  assert.ok(session.last);
  assert.equal(session.scope, "all");
  session.leave();
  assert.equal(session.last, null);
});

test("a new entry is new even if it says the same as one that is gone", () => {
  const one = (id: string, text = "Any news?") => record({}, [comment(text, { id, timestamp: "2m ago" })]);
  const last = sent(one("a"));
  assert.deepEqual([one("a"), one("b"), one("a", "Any news today?")].map((now) => holds(doc(now, last))[1]), [[], ["Any news?"], ["Any news today?"]]);
  assert.notEqual(markOf(one("a")), markOf(one("b")));
});

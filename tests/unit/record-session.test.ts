import assert from "node:assert/strict";
import { test } from "node:test";
import type { RecordExport } from "../../src/popup/session/export-snapshot.ts";
import { RecordSession, type TableSettings } from "../../src/popup/session/record-session.ts";
import { selectEntries } from "../../src/shared/activity/activity-filter.ts";
import { defaultPreferences } from "../../src/shared/preferences.ts";
import { defaultRedaction, noPolicy } from "../../src/shared/privacy/redact.ts";
import type { RecordSnapshot } from "../../src/shared/types.ts";

const record = (url: string, table = "incident", value = "a@b.com"): RecordSnapshot => ({
  adapterId: "classic", table, tableLabel: table, displayValue: "", url, warnings: [],
  fields: [{ name: "email", label: "Email", section: "Main", value }],
  activity: { present: false, loading: false, unread: 0, entries: [], warnings: [] },
});
const settings = (more: Partial<TableSettings> = {}): TableSettings => ({
  prefs: defaultPreferences(), presets: [], pinned: new Set(), sensitiveFields: new Set(), policy: noPolicy(), redaction: { ...defaultRedaction(), enabled: true }, ...more,
});
const taken = { text: "of 1" } as RecordExport;
const on = { instance: "dev1", documentId: "d" };
async function opened(first = record("1")) {
  const session = new RecordSession();
  session.receive(first, on);
  await session.load(async () => settings());
  return session;
}
const emailIn = (session: RecordSession) => session.redacted(session.current!).record.fields[0]!.value;

test("has nothing to copy until the settings are there", async () => {
  const session = new RecordSession();
  session.receive(record("1"), on);
  session.snapshot = taken;
  assert.deepEqual([session.current, session.snapshot], [null, null]);
  await session.load(async () => settings());
  assert.deepEqual(session.current!.place, { table: "incident", instance: "dev1" });
});
test("keeps choices while the same record is read again, and drops them for the next", async () => {
  const session = await opened();
  const { key } = session.redacted(session.current!).findings[0]!;
  session.keep(key, true);
  session.narrow({ author: "Abel" });
  session.snapshot = taken;
  assert.equal(emailIn(session), "a@b.com");
  // The page can lose the record for a moment while it rebuilds it.
  session.receive(null, on);
  assert.deepEqual([session.current, session.snapshot], [null, null]);
  assert.equal(session.receive(record("1"), on).isOtherRecord, false);
  await session.load(async () => settings());
  assert.deepEqual([emailIn(session), session.narrowing.author], ["a@b.com", "Abel"]);

  session.snapshot = taken;
  assert.deepEqual(session.receive(record("2"), on), { isOtherRecord: true, isOtherTable: false });
  assert.deepEqual([emailIn(session), session.narrowing.author, session.snapshot], ["[EMAIL_1]", null, null]);
});
test("tells unsaved records apart by their page, and forgets when another tab is shown", async () => {
  const session = await opened(record(""));
  assert.equal(session.receive(record(""), on).isOtherRecord, false);
  assert.equal(session.receive(record(""), { ...on, documentId: "e" }).isOtherRecord, true);
  session.leave();
  assert.equal(session.receive(record(""), { ...on, documentId: "e" }).isOtherRecord, true);
});
test("the same table on another instance has its own settings", async () => {
  const session = await opened();
  assert.equal(session.receive(record("1"), { ...on, instance: "dev2" }).isOtherTable, true);
  assert.equal(session.current, null);
  assert.equal(session.isAt({ table: "incident", instance: "dev1" }), false);
});
test("ignores settings that arrive after the user moved on or they were changed", async () => {
  const session = new RecordSession();
  const gate = Promise.withResolvers<TableSettings>();
  session.receive(record("1"), on);
  const late = session.load(() => gate.promise);
  session.receive(record("2", "problem"), on);
  await session.load(async () => settings());
  gate.resolve(settings({ pinned: new Set(["old"]) }));
  assert.equal(await late, null);
  assert.equal(session.current!.pinned.size, 0);

  // A policy that starts to enforce redaction must not lose to one read just before.
  session.reloadSettings();
  const before = Promise.withResolvers<TableSettings>();
  const outdated = session.load(() => before.promise);
  session.reloadSettings();
  const latest = session.load(async () => settings({ policy: { ...noPolicy(), enforced: true } }));
  before.resolve(settings());
  assert.equal(await outdated, null);
  assert.equal((await latest)!.policy.enforced, true);
});
test("reports settings that could not be read, but only while they are wanted", async () => {
  const session = new RecordSession();
  session.receive(record("1"), on);
  await assert.rejects(session.load(() => Promise.reject(new Error("no"))), /no/);
  assert.equal(session.current, null);
  const gate = Promise.withResolvers<TableSettings>();
  const late = session.load(() => gate.promise);
  session.leave();
  gate.reject(new Error("no"));
  assert.equal(await late, null);
});
test("holds none of a record's text after it is left", async () => {
  // The only way to see this from outside is that the same input is worked out anew.
  for (const depart of [(s: RecordSession) => s.leave(), (s: RecordSession) => void s.receive(null, on), (s: RecordSession) => void s.receive(record("2"), on)]) {
    const session = await opened();
    const { current } = session;
    const before = session.redacted(current!);
    session.snapshot = taken;
    assert.equal(session.redacted(current!), before);
    depart(session);
    assert.equal(session.snapshot, null);
    assert.notEqual(session.redacted(current!), before);
  }
});
test("choosing one of two emails sent at the same minute chooses only that one", async () => {
  const email = (text: string) => ({ kind: "email" as const, label: "Email", author: "Abel", timestamp: "2026-01-01 10:00:00", text, changes: [] });
  const withEmails = (...texts: string[]) => ({ ...record("1"), activity: { ...record("1").activity, present: true, entries: texts.map(email) } });
  const session = await opened(withEmails("For the customer", "Internal only"));
  const chosen = () => {
    const { record: of, prefs } = session.current!;
    const { chosen: positions } = selectEntries(of, { ...prefs, activityFilter: { ...prefs.activityFilter, since: "customer" } }, session.narrowing, new Date());
    return of.activity.entries.filter((_, i) => positions.has(i)).map(({ text }) => text);
  };
  const [, internal] = session.current!.record.activity.entries;
  session.narrow({ picks: new Map([[internal!.key!, false]]) });
  assert.deepEqual(chosen(), ["For the customer"]);
  // It stays left out when more loads, and when the page loses the record for a moment.
  session.receive(withEmails("Older", "For the customer", "Internal only"), on);
  assert.deepEqual(chosen(), ["Older", "For the customer"]);
  session.receive(null, on);
  session.receive(withEmails("Older", "For the customer", "Internal only"), on);
  await session.load(async () => settings());
  assert.deepEqual(chosen(), ["Older", "For the customer"]);
});
test("reads settings once for looks at the page that come close together", async () => {
  const session = new RecordSession();
  const gate = Promise.withResolvers<TableSettings>();
  let reads = 0;
  const load = () => session.load(() => (reads++, gate.promise));
  session.receive(record("1"), on);
  const first = load();
  session.receive(record("1"), on);
  assert.equal(await load(), null);
  session.receive({ ...record("1"), tableLabel: "Latest" }, on);
  assert.equal(await load(), null);
  gate.resolve(settings());
  // The one that waited gets the latest look.
  assert.equal((await first)!.record.tableLabel, "Latest");
  assert.equal(reads, 1);

  // A failure does not stand in the way of trying again.
  session.reloadSettings();
  await assert.rejects(session.load(() => Promise.reject(new Error("no"))), /no/);
  assert.ok(await session.load(async () => settings()));
});

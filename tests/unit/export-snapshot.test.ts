import assert from "node:assert/strict";
import { test } from "node:test";
import { takeCollection, takeRecord, type Wanted } from "../../src/popup/session/export-snapshot.ts";
import { RecordSession, type TableSettings } from "../../src/popup/session/record-session.ts";
import { collect, newCollection } from "../../src/shared/collection/collection.ts";
import { defaultPreferences } from "../../src/shared/preferences.ts";
import { defaultRedaction, noPolicy } from "../../src/shared/privacy/redact.ts";
import type { RecordSnapshot } from "../../src/shared/types.ts";

const record = (url: string, ...notes: string[]): RecordSnapshot => ({
  adapterId: "classic", table: "incident", tableLabel: "Incident", displayValue: `INC${url}`, url, warnings: [],
  fields: [{ name: "email", label: "Email", section: "Main", value: "a@b.com" }],
  activity: { present: true, loading: false, unread: 0, warnings: [], entries: notes.map((text, i) => ({ kind: "work_note", label: "Work notes", author: "Beth", timestamp: `2026-01-0${i + 1} 09:00`, text, changes: [] })) },
});
const on = { instance: "dev1", documentId: "d" };
const wanted = (more: Partial<Wanted> = {}): Wanted => ({ format: "markdown", prompt: "", uncopyable: [], now: new Date("2026-02-01T10:00:00Z"), ...more });
async function opened(settings: Partial<TableSettings> = {}) {
  const session = new RecordSession();
  session.leave(7);
  session.receive(record("1", "First"), on);
  await session.load(async () => ({ prefs: defaultPreferences(), presets: [], pinned: new Set(), sensitiveFields: new Set(), policy: { ...noPolicy(), rules: "r1" }, redaction: { ...defaultRedaction(), enabled: true }, ...settings }));
  return session;
}

test("says where it is from, the rules it was made under and what it holds, all of the same text", async () => {
  const session = await opened();
  const taken = takeRecord(session, wanted())!;
  assert.deepEqual([taken.tabId, taken.recordId, taken.rules, taken.scope, taken.mayCopy], [7, session.recordId, "r1", "all", true]);
  assert.deepEqual(taken.facts, { tables: ["incident"], redacted: true, privacy: false, workNotes: 1 });
  assert.match(taken.text, /\[EMAIL_1\]/);
  assert.deepEqual([taken.redaction!.replaced, taken.workNotes.length, taken.summary.tokens], [1, 1, taken.tokens]);
  assert.equal(takeRecord(session, wanted({ uncopyable: ["inc*"] }))!.mayCopy, false);
  // Taking one changes nothing, so the same again is the same.
  assert.equal(takeRecord(session, wanted())!.text, taken.text);
  assert.equal(session.snapshot, null);
});
test("stays what it was, and counts for its own record, whatever happens after", async () => {
  const session = await opened();
  const taken = takeRecord(session, wanted())!;
  const { text, recordId } = taken;
  assert.throws(() => Object.assign(taken, { text: "other" }), TypeError);

  session.receive(record("1", "First", "Second"), on);
  assert.equal(taken.text, text);
  session.receive(record("2", "Of another"), on);
  // Its text has been used by now. What it held is new to neither.
  const last = taken.remember()!;
  session.exportedAs(last, taken.scope);
  assert.equal(session.last, null);
  session.receive(record("1", "First", "Second"), on);
  assert.deepEqual([session.recordId, session.last], [recordId, last]);
  session.scope = "changes";
  assert.deepEqual(takeRecord(session, wanted())!.doc.entries.map((entry) => entry.text), ["Second"]);
});
test("counts as an export of what it was of, not of what is chosen by then", async () => {
  const session = await opened();
  session.exportedAs(takeRecord(session, wanted())!.remember()!, "all");
  session.receive(record("1", "First", "Second"), on);
  session.scope = "changes";
  const changes = takeRecord(session, wanted())!;
  assert.match(changes.warning!, /new conversation/);
  session.scope = "all";
  session.exportedAs(changes.remember()!, changes.scope);
  session.scope = "changes";
  // Still on show, so that they can be copied again.
  assert.deepEqual(takeRecord(session, wanted())!.doc.entries.map((entry) => entry.text), ["Second"]);
});
test("a timeline is of the entire record, and counts as no export", async () => {
  const session = await opened();
  session.last = takeRecord(session, wanted())!.remember();
  session.scope = "changes";
  const taken = takeRecord(session, wanted({ format: "timeline" }))!;
  assert.deepEqual([taken.scope, taken.last, taken.warning, taken.remember(), taken.doc.entries.length], ["all", null, null, null, 1]);
});
test("there is none without settings, or of an empty collection", async () => {
  const session = new RecordSession();
  session.receive(record("1"), on);
  assert.equal(takeRecord(session, wanted()), null);
  assert.equal(takeCollection([], {}, { rules: "r1", tabId: 7 }, wanted()), null);
});
test("of a collection, one record that falls short is enough for all", async () => {
  const session = await opened();
  let collection = newCollection();
  for (const redacted of [true, false]) {
    const { current, recordId } = session;
    const { selection, redaction, rules, takenAt } = takeRecord(session, wanted())!;
    collection = collect(collection, { record: current!.record, identity: `${recordId}${redacted}`, prefs: current!.prefs, selection, redact: session.redactor(current!), redaction: redacted ? redaction : null, rules, now: takenAt });
  }
  // Redaction goes by the record on screen, so the second gets its table here.
  collection = { ...collection, records: collection.records.map((one, i) => ({ ...one, doc: { ...one.doc, table: i ? "problem" : "incident" } })) };
  const take = (count: number, more: Partial<Wanted> = {}) => takeCollection(collection.records.slice(0, count), collection, { rules: "r1", tabId: 7 }, wanted(more))!;
  assert.deepEqual([take(1).facts.redacted, take(2).facts.redacted], [true, false]);
  assert.deepEqual([take(1, { uncopyable: ["problem"] }).mayCopy, take(2, { uncopyable: ["problem"] }).mayCopy], [true, false]);
  const { recordId, tabId, rules, workNotes, facts } = take(2);
  assert.deepEqual([recordId, tabId, rules, workNotes.length, facts.workNotes, facts.tables], [null, 7, "r1", 2, 2, ["incident", "problem"]]);
  assert.equal(take(2).remember(), null);
});
test("what it says it saves does not depend on what is chosen or on the prompt", async () => {
  const session = await opened();
  const long = "It fails again. ".repeat(200);
  session.receive(record("1", long), on);
  session.exportedAs(takeRecord(session, wanted())!.remember()!, "all");
  session.receive(record("1", long, "Second"), on);
  const saved = [];
  for (const scope of ["all", "changes", "activity"] as const) {
    session.scope = scope;
    for (const prompt of ["", "Summarise this. ".repeat(100)]) saved.push(takeRecord(session, wanted({ prompt }))!.news);
  }
  assert.ok(saved[0]!.saved > 0);
  for (const news of saved) assert.deepEqual(news, saved[0]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { buildExport } from "../../src/shared/export/export.ts";
import { renderMarkdown } from "../../src/shared/export/markdown.ts";
import { defaultPreferences } from "../../src/shared/preferences.ts";
import { findingsIn } from "../../src/shared/privacy/findings.ts";
import { canLeaveIn, defaultRedaction, noPolicy, parseDomains, parseFieldNames, parsePatterns, redactRecord, Search, suggestFields, withPolicy } from "../../src/shared/privacy/redact.ts";
import type { ActivityEntry, RecordSnapshot } from "../../src/shared/types.ts";

const field = (name: string, value: string, label = name) => ({ name, label, section: "Main", value });
const entry = (text: string, more: Partial<ActivityEntry> = {}): ActivityEntry => ({ kind: "comment", label: "Comments", author: "Abel Tuter", timestamp: "2026-02-14 10:00:00", text, changes: [], ...more });
const record = (fields: RecordSnapshot["fields"], entries: ActivityEntry[] = []): RecordSnapshot => ({
  adapterId: "classic", table: "incident", tableLabel: "Incident", displayValue: "INC1", url: "https://dev1.example.com/incident.do?sys_id=1", fields, warnings: [],
  activity: { present: true, loading: false, unread: 0, entries, warnings: [] },
});
const on = { ...defaultRedaction(), enabled: true };
const run = (r: RecordSnapshot, sensitive: string[] = [], kept: string[] = [], settings = on) => redactRecord(r, settings, new Set(sensitive), new Set(kept));

test("does nothing until switched on", () => {
  const original = record([field("email", "a@b.com")]);
  assert.deepEqual(redactRecord(original, defaultRedaction(), new Set(["email"]), new Set()), { record: original, findings: [], lookalikes: [] });
});
test("gives a value the same placeholder everywhere", () => {
  const { record: out } = run(record([field("description", "A@b.com wrote to c@d.com")], [entry("a@b.com replied")]));
  assert.equal(out.fields[0]!.value, "[EMAIL_1] wrote to [EMAIL_2]");
  assert.equal(out.activity.entries[0]!.text, "[EMAIL_1] replied");
});
test("follows a sensitive field's value into activity, authors and field changes", () => {
  const { record: out } = run(
    record([field("caller_id", "Abel Tuter", "Caller")], [entry("abel tuter called", { changes: [{ field: "Caller", change: "Abel Tuter was Beth Anglin" }] })]),
    ["caller_id"],
  );
  assert.ok(!/\b(?:Abel|Beth)\b/i.test(JSON.stringify([out.fields[0]!.value, out.activity.entries])));
  assert.equal(out.activity.entries[0]!.author, out.fields[0]!.value);
});
test("hides each name in a sensitive list, but not a short common value", () => {
  const { record: out } = run(record([field("watch_list", "Abel Tuter, Fred Luddy"), field("vip", "Yes")], [entry("Yes, ask Fred Luddy")]), ["watch_list", "vip"]);
  assert.equal(out.activity.entries[0]!.text.startsWith("Yes, ask [SENSITIVE_"), true);
  assert.match(out.fields[1]!.value, /^\[SENSITIVE_\d\]$/);
});
test("goes by a field's name when the value alone says nothing", () => {
  const { record: out } = run(record([field("u_phone", "4567 89"), field("employee_number", "AB9"), field("account_name", "Acme")]));
  assert.deepEqual(out.fields.map(({ value }) => value), ["[PHONE_1]", "[ID_1]", "Acme"]);
});
test("leaves in what the user kept, but not what is inside it", () => {
  const text = "http://wiki.corp/?u=a@b.com";
  const first = run(record([field("description", text)]));
  assert.equal(first.record.fields[0]!.value, "[EMAIL_1]");
  const second = run(record([field("description", text)]), [], [first.findings[0]!.key]);
  assert.equal(second.record.fields[0]!.value, "http://wiki.corp/?u=[EMAIL_2]");
  assert.deepEqual(second.findings.filter(({ text: found }) => text.includes(found)).map(({ kept }) => kept), [true, false]);
});
test("leaves in overlapping matches that the user kept as one", () => {
  // The marked value ends inside the address, so neither match holds the other.
  const r = record([field("description", "Ask Abel Tuter-x@b.com"), field("caller_id", "Ask Abel Tuter")]);
  const found = run(r, ["caller_id"]).findings.find(({ text }) => text === "Ask Abel Tuter-x@b.com")!;
  assert.equal(found.kind, "sensitive");
  assert.equal(run(r, ["caller_id"], [found.key]).record.fields[0]!.value, "Ask Abel Tuter-x@b.com");
});
test("checks attachment names", () => {
  const { record: out } = run({ ...record([]), attachments: [{ name: "a@b.com.log", size: "" }, { name: "error.log", size: "2 KB" }] });
  assert.equal(out.attachments![0]!.name.includes("a@b.com"), false);
  assert.equal(out.attachments![1]!.name, "error.log");
});
test("still checks inside a sensitive field that was left in", () => {
  const r = record([field("description", "Abel Tuter uses password: hunter2")]);
  const { record: out, findings } = run(r, ["description"], ["sensitive:abel tuter uses password: hunter2"]);
  assert.equal(out.fields[0]!.value, "Abel Tuter uses password: [CREDENTIAL_1]");
  assert.ok(findings.some(({ kind, kept }) => kind === "sensitive" && kept));
});
test("covers the record link and a sensitive number in the heading", () => {
  const { record: out } = run(record([field("number", "INC1")]), ["number"]);
  const output = renderMarkdown(buildExport(out, { ...defaultPreferences(), includeLink: true }, { now: new Date(0), boundary: "x", redacted: 2 }));
  assert.match(output, /^# Incident \[SENSITIVE_1\]\n/);
  assert.match(output, /- Link: \[INTERNAL_URL_1\]/);
  assert.match(output, /Redaction: Enabled, 2 values replaced[\s\S]*may have missed some/);
  assert.ok(!/INC1|example\.com/.test(output));
});
test("keeps ticket numbers, dates and table names", () => {
  const { record: out, findings } = run(record([field("number", "INC1"), field("opened_at", "2026-02-14 10:00:00")]));
  assert.deepEqual([out.displayValue, out.fields[1]!.value], ["INC1", "2026-02-14 10:00:00"]);
  assert.ok(findings.every(({ kind }) => kind === "url"));
});
test("reads formats and domains as typed", () => {
  assert.deepEqual(parsePatterns("EMP-####\n C@@## ,x"), ["EMP-####", "C@@##"]);
  assert.deepEqual(parseDomains("https://Wiki.Acme.com/home\n*.acme.net\nnot a domain"), ["wiki.acme.com", "acme.net"]);
});
test("lists a value left in only while the export has it, however the format escapes it", () => {
  const text = "https://wiki.corp/_a_*b*c";
  const r = record([field("description", text), field("other", "x")]);
  const { record: out, findings } = run(r, [], [run(r).findings[0]!.key]);
  const listed = (prefs: ReturnType<typeof defaultPreferences>) => {
    const doc = buildExport(out, prefs, { now: new Date(0), boundary: "x", redacted: 0 });
    return findingsIn(renderMarkdown(doc), doc, findings).map(({ finding }) => finding.text);
  };
  assert.deepEqual(listed(defaultPreferences()), [text]);
  assert.deepEqual(listed({ ...defaultPreferences(), exceptions: { description: false } }), []);
});
test("never reuses a placeholder that the record already contains", () => {
  const { record: out } = run(record([field("description", "[EMAIL_1] and sample@example.org")], [entry("c@d.com, see [email_02] and EMAIL_3")]));
  assert.equal(out.fields[0]!.value, "[EMAIL_1] and [EMAIL_4]");
  assert.match(out.activity.entries[0]!.text, /^\[EMAIL_5\], see/);
});
test("warns of text that looks like a placeholder only if it is exported", () => {
  const r = record([field("description", "See [EMAIL_1]"), field("notes", "See [PHONE_2] and a@b.com")], [entry("See [IP_3]")]);
  const { record: out, lookalikes } = run(r);
  const warnings = (prefs: Partial<ReturnType<typeof defaultPreferences>>) =>
    buildExport(out, { ...defaultPreferences(), ...prefs }, { now: new Date(), boundary: "x", redacted: 0, lookalikes }).warnings.filter((text) => /placeholder/.test(text)).join();
  const off = { comment: false, work_note: false, field_change: false, email: false, other: false };
  assert.match(warnings({}), /looks like a placeholder: \[EMAIL_1\], \[PHONE_2\], \[IP_3\]\. It was not put there by this export/);
  assert.match(warnings({ exceptions: { description: false }, activity: off }), /: \[PHONE_2\]\. It/);
  assert.equal(warnings({ exceptions: { description: false, notes: false }, activity: off }), "");
  // Its number is still not used again, since the user can select it at any time.
  assert.match(out.fields[1]!.value, /and \[EMAIL_2\]$/);
});
test("covers labels, sections, change names and warnings", () => {
  const r = record([field("x", "1", "Reply to a@b.com")], [entry("", { label: "Mail a@b.com", changes: [{ field: "Seen by a@b.com", change: "yes" }] })]);
  const { record: out } = run({ ...r, tableLabel: "Desk a@b.com", fields: [{ ...r.fields[0]!, section: "For a@b.com" }], warnings: ["Lost a@b.com"], activity: { ...r.activity, warnings: ["Cut a@b.com"] } });
  assert.equal(JSON.stringify(out).includes("a@b.com"), false);
  assert.equal(out.fields[0]!.label, "Reply to [EMAIL_1]");
  assert.deepEqual(run(record([field("state", "New", "State")])).record.fields[0], field("state", "New", "State"));
});
test("suggests only fields on the form that nothing covers yet", () => {
  const fields = ["caller_id", "watch_list", "u_birth_date", "phone", "state"].map((name) => field(name, "x"));
  assert.deepEqual(suggestFields(fields, defaultRedaction().suggestions, new Set(["watch_list"])).map(({ name }) => name), ["caller_id", "u_birth_date"]);
  assert.deepEqual(suggestFields(fields, ["st.te", "*list"], new Set()).map(({ name }) => name), ["watch_list"]);
  assert.deepEqual(parseFieldNames("Caller_ID\n*\nbad name, *birth*"), ["caller_id", "*birth*"]);
});
test("an enforced policy overrides what the user chose, a normal one does not", () => {
  const off = { ...defaultRedaction(), kinds: { ...defaultRedaction().kinds, email: false } };
  const enforced = { ...noPolicy(), enforced: true };
  assert.deepEqual([withPolicy(off, enforced).enabled, withPolicy(off, enforced).kinds.email], [true, true]);
  assert.deepEqual([withPolicy(off, noPolicy()).enabled, withPolicy(off, noPolicy()).kinds.email], [false, false]);
  assert.deepEqual([noPolicy(), enforced, { ...enforced, allowExceptions: true }].map(canLeaveIn), [true, false, true]);
});
test("what was found before is not used after the settings or the text change, nor kept once cleared", () => {
  const search = new Search();
  const r = record([field("description", "EMP-1234 and a@b.com")]);
  const value = (settings: typeof on, of = r) => redactRecord(of, settings, new Set(), new Set(), search).record.fields[0]!.value;
  assert.equal(value(on), "EMP-1234 and [EMAIL_1]");
  assert.equal(value({ ...on, patterns: ["EMP-####"] }), "[ID_1] and [EMAIL_1]");
  assert.equal(value({ ...on, kinds: { ...on.kinds, email: false } }), "EMP-1234 and a@b.com");
  assert.equal(value(on, record([field("description", "c@d.com")])), "[EMAIL_1]");
  assert.equal(value(on), "EMP-1234 and [EMAIL_1]");
  search.clear();
  assert.equal(value(on), "EMP-1234 and [EMAIL_1]");
});

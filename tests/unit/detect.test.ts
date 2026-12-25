import assert from "node:assert/strict";
import { test } from "node:test";
import { detect, KINDS, mergeSpans, type DetectOptions, type Kind } from "../../src/shared/privacy/detect.ts";

const all = Object.fromEntries(KINDS.map((kind) => [kind, true])) as Record<Kind, boolean>;
const options: DetectOptions = { kinds: all, patterns: ["EMP-####", "@@######"], domains: ["acme.example", "dev1.service-now.com"], values: ["Abel Tuter"] };
const find = (text: string) => mergeSpans(detect(text, options)).map(({ start, end, kind }) => `${kind}: ${text.slice(start, end)}`);

const cases: [string, string[]][] = [
  ["Write to abel.tuter+it@mail.example.co.uk.", ["email: abel.tuter+it@mail.example.co.uk"]],
  // Phones
  ["Call +44 (0)20 7946 0958 today", ["phone: +44 (0)20 7946 0958"]],
  ["(555) 123-4567 or 555-123-4567", ["phone: (555) 123-4567", "phone: 555-123-4567"]],
  ["Mobile 07911 123456", ["phone: 07911 123456"]],
  ["phone number is 4567890", ["phone: 4567890"]],
  ["+1 555 123 4567 2026-02-14", ["phone: +1 555 123 4567"]],
  ["0123456789", ["phone: 0123456789"]],
  // Addresses
  ["from 10.1.2.3:8080 to 203.0.113.9", ["ip: 10.1.2.3", "ip: 203.0.113.9"]],
  ["2001:db8::1 and fe80::1ff:fe23:4567:890a", ["ip: 2001:db8::1", "ip: fe80::1ff:fe23:4567:890a"]],
  ["Phone:+1-555-123-4567, Tel:4567890", ["phone: +1-555-123-4567", "phone: 4567890"]],
  // Internal and public URLs
  ["See https://wiki.corp/page?id=1.", ["url: https://wiki.corp/page?id=1"]],
  ["http://intranet/a, http://10.0.0.5/x", ["url: http://intranet/a", "ip: http://10.0.0.5/x"]],
  ["https://dev1.service-now.com/incident.do and app.acme.example/login", ["url: https://dev1.service-now.com/incident.do", "url: app.acme.example/login"]],
  ["\\\\fileserver\\share\\doc.txt", ["url: \\\\fileserver\\share\\doc.txt"]],
  ["db01.prod.internal is down", ["url: db01.prod.internal"]],
  // Credentials: only the value goes, so the text still says what it was
  ["Password: Winter,2026;x and user", ["credential: Winter,2026;x"]],
  ['"client_secret": "a b c d"', ["credential: a b c d"]],
  ["db_password=hunter2", ["credential: hunter2"]],
  ["the temp password is Welcome1!", ["credential: Welcome1!"]],
  ["Authorization: Bearer abcdef1234567890", ["credential: abcdef1234567890"]],
  ["Authorization: Basic dXNlcjpwYXNz", ["credential: dXNlcjpwYXNz"]],
  ["postgres://app:s3cret@db.example.com/x", ["credential: s3cret"]],
  ["key AKIAABCDEFGHIJKLMNOP", ["credential: AKIAABCDEFGHIJKLMNOP"]],
  ["-----BEGIN RSA PRIVATE KEY-----\nabc\ndef\n-----END RSA PRIVATE KEY----- ok", ["credential: -----BEGIN RSA PRIVATE KEY-----\nabc\ndef\n-----END RSA PRIVATE KEY-----"]],
  ["-----BEGIN PRIVATE KEY-----\ncut off", ["credential: -----BEGIN PRIVATE KEY-----\ncut off"]],
  // Identifiers
  ["Employee ID: 48213, customer number C-9921, customer #1234", ["identifier: 48213", "identifier: C-9921", "identifier: 1234"]],
  ["badge emp-1234 for AB123456", ["identifier: emp-1234", "identifier: AB123456"]],
  // Values of sensitive fields
  ["Spoke to ABEL  TUTER about it", ["sensitive: ABEL  TUTER"]],
  // ServiceNow sessions, as cookies, headers and HAR entries
  ["Cookie: glide_user_route=glide.abc123; JSESSIONID=8F2C1A; x=1", ["credential: glide.abc123", "credential: 8F2C1A"]],
  ["glide_session_store=77AB12CD", ["credential: 77AB12CD"]],
  ["X-UserToken: 0a1b2c3d4e", ["credential: 0a1b2c3d4e"]],
  ['{ "name": "JSESSIONID", "value": "8F2C1A" }', ["credential: 8F2C1A"]],
  ['{"name":"X-UserToken","value":"0a1b2c3d"}', ["credential: 0a1b2c3d"]],
  // Overlaps go as one, leaving nothing of either, under the most serious kind
  ["postgres://app:s3cret@db.internal/x", ["credential: postgres://app:s3cret@db.internal/x"]],
  ["https://wiki.corp/u?mail=a@b.com&x=1", ["email: https://wiki.corp/u?mail=a@b.com&x=1"]],
];
for (const [text, expected] of cases) test(`finds: ${text.slice(0, 60)}`, () => assert.deepEqual(find(text), expected));

test("leaves ordinary ticket text alone", () => {
  for (const text of [
    "INC0010001 was opened on 2026-02-14 10:00:00 and closed 14.02.2026 09:30",
    "Priority 1 - Critical, 12 users, 99.95% uptime, $1,234.56",
    "Upgraded from version 10.0.19.1 to v1.2.3.4, build 22.4.1.0",
    "The password is expired. Password reset is needed.",
    "See https://www.example.com/docs and example.com",
    "Take the local train. Contact corp. comms at 10:00:00.",
    "std::vector, 12:34:56, a::b, ratio 16:9",
    "The customer called, user 2 failed, account locked",
    "CHG0000012345 and RITM0012345, ref 00000123456",
    "Did basic troubleshooting, then basic authentication",
    "Abelian group, Tuter",
    "string:1234567, recall 1234567, at 12:34:56 7890",
    "Error 0x80070005 at line 1024, KB5034441",
  ]) assert.deepEqual(find(text), [], text);
});

test("ignores empty entries, and dots around a domain", () => {
  const blank = { ...options, patterns: ["", " "], values: ["", "  "], domains: ["", ".", " .acme.example. "] };
  assert.deepEqual(detect("See app.acme.example now", blank).map(({ start, end }) => [start, end]), [[4, 20]]);
});

test("respects which kinds are on", () => {
  const only = { ...options, kinds: { ...(Object.fromEntries(KINDS.map((k) => [k, false])) as Record<Kind, boolean>), ip: true } };
  assert.deepEqual(detect("a@b.com 10.0.0.1 Abel Tuter", only).map(({ kind }) => kind), ["ip"]);
});

test("stays quick on long awkward text", () => {
  const start = performance.now();
  for (const unit of ["a", "a.", "1 ", "1-", "a:", "password ", "\\\\a", "http://", "a@", "0", "token=", "-----BEGIN PRIVATE KEY-----"]) detect(unit.repeat(20_000), options);
  assert.ok(performance.now() - start < 4000, `took ${performance.now() - start} ms`);
});

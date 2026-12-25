import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { isClear, loadAiPolicy, obstacles, type PasteFacts } from "../../src/shared/policy/ai-policy.ts";
import { isCopyable, loadUncopyable } from "../../src/shared/policy/copy-policy.ts";
import { CHATS } from "../../src/shared/chats.ts";

const original = globalThis.chrome;
afterEach(() => void (globalThis.chrome = original));
const load = (aiProviders?: unknown) => {
  globalThis.chrome = { storage: { managed: { get: async () => (aiProviders === undefined ? {} : { aiProviders }) } } } as unknown as typeof chrome;
  return loadAiPolicy();
};
const chatsOf = async (policy?: unknown) => (await load(policy)).chats.map(({ id }) => id);
const facts = (more: Partial<PasteFacts> = {}): PasteFacts => ({ tables: ["incident"], redacted: false, privacy: false, workNotes: 0, reviewed: false, ...more });
const inTheWay = async (policy: unknown, more: Partial<PasteFacts> = {}) => Object.entries(obstacles(await load(policy), facts(more))).filter(([, is]) => is).map(([name]) => name);

test("allows everything without a policy", async () => {
  for (const none of [undefined, {}]) {
    assert.equal((await chatsOf(none)).length, 4);
    assert.ok(isClear(obstacles(await load(none), facts({ workNotes: 2 }))));
    assert.equal((await load(none)).clipboard, true);
  }
});
test("offers only the chats allowed", async () => {
  assert.deepEqual(await chatsOf({ allowed: ["Copilot ", "claude", "other", 1] }), ["claude", "copilot"]);
  assert.deepEqual(await chatsOf({ allowed: [] }), []);
});
test("asks for each thing that is required, until it is there", async () => {
  assert.deepEqual(await inTheWay({ requireRedaction: true, requirePrivacyMode: true, confirmBeforePaste: true }), ["redaction", "privacy", "review"]);
  assert.deepEqual(await inTheWay({ requireRedaction: true, requirePrivacyMode: true, confirmBeforePaste: true }, { redacted: true, privacy: true, reviewed: true }), []);
  assert.deepEqual(await inTheWay({ reviewWorkNotes: true }), []);
  assert.deepEqual(await inTheWay({ reviewWorkNotes: true }, { workNotes: 1 }), ["review"]);
  assert.deepEqual(await inTheWay({ requireRedaction: false, confirmBeforePaste: false }), []);
});
test("rules out tables by name, whatever else is in order", async () => {
  const policy = { blockedTables: ["sn_hr_*", " Problem "] };
  const done = { redacted: true, privacy: true, reviewed: true };
  for (const table of ["sn_hr_core_case", "problem"]) assert.deepEqual(await inTheWay(policy, { ...done, tables: [table] }), ["table"]);
  for (const table of ["incident", "problem_task", "x_sn_hr_y"]) assert.deepEqual(await inTheWay(policy, { ...done, tables: [table] }), []);
  assert.deepEqual(await inTheWay(policy, { ...done, tables: [""] }), ["table"]); // It could be any.
  assert.deepEqual(await inTheWay(policy, { ...done, tables: ["incident", "problem"] }), ["table"]); // One is enough.
});
test("a mistake makes it stricter, never looser", async () => {
  for (const wrong of [null, "copilot", [], 1]) assert.deepEqual(await chatsOf(wrong), []);
  for (const allowed of ["copilot", null, {}, ["other"]]) assert.deepEqual(await chatsOf({ allowed }), []);
  assert.deepEqual(await inTheWay({ blockedTables: "sn_hr_case", requireRedaction: "yes", requirePrivacyMode: null }), ["table", "redaction", "privacy"]);
  assert.equal((await load({ allowClipboardFallback: "no" })).clipboard, false);
});
test("blocks copying by table, apart from the rules for chats", async () => {
  const mayCopy = async (policy: object, table = "incident") => {
    globalThis.chrome = { storage: { managed: { get: async (name: string) => ({ [name]: (policy as Record<string, unknown>)[name] }) } } } as unknown as typeof chrome;
    return isCopyable(table, await loadUncopyable());
  };
  assert.equal(await mayCopy({}), true);
  assert.equal(await mayCopy({ aiProviders: { blockedTables: ["incident"] } }), true);
  const policy = { copy: { blockedTables: ["inc*"] } };
  assert.deepEqual([await mayCopy(policy), await mayCopy(policy, "problem"), await mayCopy(policy, "")], [false, true, false]);
  assert.ok(isClear(obstacles(await loadAiPolicy(), facts())));
  for (const wrong of ["incident", null, [], { blockedTables: "problem" }]) assert.equal(await mayCopy({ copy: wrong }), false);
});
test("the schema for administrators names the same settings and chats", () => {
  const { properties } = JSON.parse(readFileSync("src/managed-schema.json", "utf8")).properties.aiProviders;
  assert.deepEqual(properties.allowed.items.enum, CHATS.map(({ id }) => id));
  const source = readFileSync("src/shared/policy/ai-policy.ts", "utf8");
  for (const name of Object.keys(properties)) assert.match(source, new RegExp(`\\b${name}\\b`));
});

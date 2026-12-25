import assert from "node:assert/strict";
import { test } from "node:test";
import { useChatBox } from "../../src/background/paste.ts";
import { CHAT } from "../../src/shared/limits.ts";
import { noPolicy } from "../../src/shared/privacy/redact.ts";

test("a change of the organisation's rules stops a record that waits to be pasted", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let policy: unknown = {};
  let redaction: unknown;
  let onPolicy = () => {};
  /** What the page holds. */
  let look = "missing";
  let pasted: string[] = [];
  let told: string[] = [];
  let notes: string[] = [];
  const nothing = { addListener: () => {} };
  let onMessage: (message: object, sender: object, respond: (answer: unknown) => void) => unknown = () => {};
  const original = globalThis.chrome;
  globalThis.chrome = {
    runtime: { onMessage: { addListener: (listener: typeof onMessage) => (onMessage = listener) }, sendMessage: async ({ outcome }: { outcome: string }) => void told.push(outcome) },
    permissions: { onAdded: nothing, contains: async () => true },
    storage: {
      managed: { get: async () => (policy === null ? Promise.reject(new Error("IO error")) : { aiProviders: policy, redaction }), onChanged: { addListener: (listener: typeof onPolicy) => (onPolicy = listener) } },
      session: { get: async () => ({}), remove: async () => {} },
    },
    alarms: { onAlarm: nothing },
    tabs: { onRemoved: nothing, create: async () => ({ id: 1 }), get: async () => ({}) },
    scripting: {
      executeScript: async ({ func, args }: { func: unknown; args: [unknown, string | null] }) => {
        if (func !== useChatBox) return void notes.push(String(args[0]));
        if (args[1] !== null) pasted.push(args[1]);
        return [{ frameId: 0, documentId: "d", result: args[1] === null ? look : "pasted" }];
      },
    },
  } as unknown as typeof chrome;
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((done) => setImmediate(done));
  };
  const pass = async (looks: number) => {
    for (; looks; looks--) {
      t.mock.timers.tick(CHAT.poll);
      await settle();
    }
  };
  let id = 0;
  const send = async () => {
    [policy, redaction, look, pasted, told, notes] = [{}, undefined, "missing", [], [], []];
    const facts = { tables: ["incident"], redacted: false, privacy: false, workNotes: 0, reviewed: false };
    onMessage({ type: "open-chat", request: { id: String(++id), chatId: "claude", tabId: 2, text: "x", copied: true, facts, last: null, rules: noPolicy().rules } }, {}, () => {});
    await settle();
    await pass(3);
    assert.deepEqual([pasted, told], [[], []]);
  };
  const log = console.error;
  try {
    await import("../../src/background/index.ts");
    // The last is about redaction. The text was written before it, so it may hold what has to be redacted now.
    for (const rule of [{ allowed: [] }, { requireRedaction: true }, { blockedTables: ["inc*"] }, { enforced: true }]) {
      // Whether or not Chrome says that it changed.
      for (const isTold of [true, false]) {
        await send();
        if ("enforced" in rule) redaction = rule;
        else policy = rule;
        if (isTold) onPolicy();
        else look = "ready";
        await settle();
        await pass(2);
        assert.deepEqual([pasted, told], [[], ["disallowed"]], JSON.stringify([rule, isTold]));
        assert.match(notes.at(-1)!, /no longer allow it\.$/); // And not to paste it by hand.
      }
    }
    // One that changes nothing for this record.
    await send();
    policy = { blockedTables: ["problem"] };
    onPolicy();
    look = "ready";
    await settle();
    await pass(1);
    assert.deepEqual([pasted, told], [["x"], ["pasted"]]);
    // It waits while the policy cannot be read.
    await send();
    policy = null;
    look = "ready";
    console.error = () => {};
    onPolicy();
    await settle();
    await pass(3);
    assert.deepEqual([pasted, told], [[], []]);
    policy = {};
    await pass(1);
    assert.deepEqual([pasted, told], [["x"], ["pasted"]]);
  } finally {
    console.error = log;
    globalThis.chrome = original;
  }
});

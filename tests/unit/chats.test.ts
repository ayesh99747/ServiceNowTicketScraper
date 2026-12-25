import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { CHATS, isChat } from "../../src/shared/chats.ts";
import { noPolicy } from "../../src/shared/privacy/redact.ts";

test("has access to exactly the sites the buttons use, from the start", () => {
  const manifest = JSON.parse(readFileSync("src/manifest.json", "utf8"));
  assert.deepEqual(manifest.host_permissions, CHATS.flatMap(({ origins }) => origins));
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.deepEqual(["https://claude.ai/chat/1", "https://claude.ai.example.com/", "https://dev1.service-now.com/", ""].map(isChat), [true, false, false, false]);
  for (const { url, origins } of CHATS) assert.ok(origins.includes(`${new URL(url).origin}/*`));
});

test("uses nothing newer than the oldest Chrome it says it works on", () => {
  assert.equal(JSON.parse(readFileSync("src/manifest.json", "utf8")).minimum_chrome_version, "123");
  // With the version of Chrome that brought each. Type checking does not know about these.
  const NEWER = { "URL.parse(": 126, "Promise.try(": 128, "RegExp.escape(": 136, "Error.isError(": 134, "Math.sumPrecise(": 147, "Iterator.concat(": 146, ".toBase64(": 140, ".getOrInsert(": 145, ".moveBefore(": 133 };
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts"));
  const used = files.flatMap((file) => Object.keys(NEWER).filter((api) => readFileSync(`src/${file}`, "utf8").includes(api)).map((api) => `${file}: ${api}`));
  assert.deepEqual(used, []);
  const { parse } = URL;
  try {
    delete (URL as { parse?: unknown }).parse;
    assert.deepEqual(["https://claude.ai/new", "https://dev1.service-now.com/", "nonsense"].map(isChat), [true, false, false]);
  } finally {
    URL.parse = parse;
  }
});

test("follows a request from acceptance to its end", async () => {
  type Listener = (...args: any[]) => unknown;
  let session: Record<string, any> = {};
  let allowed = false;
  let failing = false;
  let policy: Record<string, unknown> = {};
  const facts = { tables: ["incident"], redacted: false, privacy: false, workNotes: 1, reviewed: false };
  let onMessage: Listener = () => {};
  let onAdded: Listener = () => {};
  let onAlarm: Listener = () => {};
  const alarms = new Map<string, number>();
  const opened: string[] = [];
  const told: string[] = [];
  const original = globalThis.chrome;
  globalThis.chrome = {
    runtime: { onMessage: { addListener: (listener: Listener) => (onMessage = listener) }, sendMessage: async ({ id, outcome }: { id: string; outcome: string }) => void told.push(`${id} ${outcome}`) },
    permissions: { onAdded: { addListener: (listener: Listener) => (onAdded = listener) }, contains: async () => allowed },
    storage: {
      managed: { get: async () => policy },
      session: {
        get: async () => ({ ...session }),
        set: async (items: object) => (failing ? Promise.reject(new Error("QUOTA_BYTES quota exceeded")) : void Object.assign(session, items)),
        remove: async (key: string) => void delete session[key],
      },
    },
    alarms: { onAlarm: { addListener: (listener: Listener) => (onAlarm = listener) }, create: async (name: string, { when }: { when: number }) => void alarms.set(name, when), clear: async (name: string) => alarms.delete(name) },
    // Without an id there is no tab to paste into, which ends it there.
    tabs: { onRemoved: { addListener: () => {} }, create: async ({ url }: { url: string }) => (opened.push(url), {}) },
  } as unknown as typeof chrome;
  const settle = () => new Promise((done) => setTimeout(done, 20));
  const send = (message: object) => new Promise((answer) => void (onMessage(message, {}, answer) === true || answer("ignored")));
  const ask = (id: string, chatId = "claude", tabId = 1) => send({ type: "open-chat", request: { id, chatId, tabId, text: "x", copied: true, facts: { ...facts }, rules: noPolicy().rules } });
  const waiting = () => Object.values(session).map(({ id }) => id);
  const log = console.error;
  try {
    await import("../../src/background/index.ts");
    assert.equal(await send({ type: "show-in-panel" }), "ignored");

    // One can wait for each chat. Asking the same chat again replaces the earlier one, which is told.
    assert.equal(await ask("1"), true);
    assert.equal(await ask("2", "gemini", 2), true);
    assert.deepEqual([opened, waiting(), alarms.size], [[], ["1", "2"], 2]);
    assert.equal(await ask("3"), true);
    assert.deepEqual([waiting(), told.splice(0)], [["2", "3"], ["1 cancelled"]]);
    // Refusing one leaves the other, and one that has ended cannot take a newer one with it.
    await send({ type: "cancel-chat", id: "1" });
    assert.deepEqual(waiting(), ["2", "3"]);
    await send({ type: "cancel-chat", id: "2" });
    assert.deepEqual([waiting(), told.splice(0), alarms.size], [["3"], ["2 cancelled"], 1]);

    // Without an answer the text is deleted at the time limit, whether or not anything else happens.
    const [[alarm, when]] = [...alarms] as [[string, number]];
    assert.ok(when - Date.now() <= 60_000);
    onAlarm({ name: alarm });
    await settle();
    assert.deepEqual([session, told.splice(0), opened], [{}, ["3 expired"], []]);

    // Once access is given it is delivered, once only.
    await ask("4");
    allowed = true;
    onAdded();
    onAdded();
    await settle();
    assert.deepEqual([opened, session, alarms.size, told.splice(0)], [["https://claude.ai/new"], {}, 0, ["4 not-opened"]]);

    // With access from the start, the text is never stored. That must work even if nothing can be.
    failing = true;
    assert.equal(await ask("5", "gemini"), true);
    await settle();
    assert.deepEqual([opened.length, session, told.splice(0)], [2, {}, ["5 not-opened"]]);
    allowed = false;
    console.error = () => {};
    assert.equal(await ask("6"), false);
    assert.equal(await ask("7", "nonsense"), false);
    failing = false;
    assert.equal(await ask("8"), true); // One failure does not hold up the next.

    // Late, in case the alarm is.
    Object.values(session)[0].since -= 2 * 60_000;
    allowed = true;
    onAdded();
    await settle();
    assert.deepEqual([opened.length, session, told.splice(0)], [2, {}, ["8 expired"]]);

    // What the organisation rules out is not opened, even if it was asked for before.
    allowed = false;
    assert.equal(await ask("9"), true);
    policy = { aiProviders: { allowed: ["copilot"] } };
    console.error = () => {};
    assert.equal(await ask("10", "gemini"), false);
    allowed = true;
    assert.equal(await ask("11"), false);
    onAdded();
    await settle();
    assert.deepEqual([opened.length, session, told], [2, {}, ["9 disallowed"]]);
    // Nor is one that lacks what is required, whatever the popup thought.
    for (const rule of [{ requireRedaction: true }, { requirePrivacyMode: true }, { confirmBeforePaste: true }, { reviewWorkNotes: true }, { blockedTables: ["inc*"] }]) {
      policy = { aiProviders: rule };
      assert.equal(await ask("12"), false, JSON.stringify(rule));
    }
    Object.assign(facts, { redacted: true, privacy: true, reviewed: true });
    policy = { aiProviders: { requireRedaction: true, requirePrivacyMode: true, confirmBeforePaste: true, reviewWorkNotes: true, blockedTables: ["problem"] } };
    assert.equal(await ask("13"), true);
    await settle();
    assert.equal(opened.length, 3);
  } finally {
    console.error = log;
    globalThis.chrome = original;
  }
});

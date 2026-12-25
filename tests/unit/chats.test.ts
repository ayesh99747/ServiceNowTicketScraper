import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CHATS, isChat } from "../../src/shared/chats.ts";

test("has access to exactly the sites the buttons use, from the start", () => {
  const manifest = JSON.parse(readFileSync("src/manifest.json", "utf8"));
  assert.deepEqual(manifest.host_permissions, CHATS.flatMap(({ origins }) => origins));
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.deepEqual(["https://claude.ai/chat/1", "https://claude.ai.example.com/", "https://dev1.service-now.com/", ""].map(isChat), [true, false, false, false]);
  for (const { url, origins } of CHATS) assert.ok(origins.includes(`${new URL(url).origin}/*`));
});

test("follows a request from acceptance to its end", async () => {
  type Listener = (...args: any[]) => unknown;
  let session: Record<string, any> = {};
  let allowed = false;
  let failing = false;
  let onMessage: Listener = () => {};
  let onAdded: Listener = () => {};
  const opened: string[] = [];
  const told: unknown[] = [];
  const original = globalThis.chrome;
  globalThis.chrome = {
    runtime: { onMessage: { addListener: (listener: Listener) => (onMessage = listener) }, sendMessage: async (message: unknown) => void told.push(message) },
    permissions: { onAdded: { addListener: (listener: Listener) => (onAdded = listener) }, contains: async () => allowed },
    storage: {
      session: {
        get: async () => ({ ...session }),
        set: async (items: object) => (failing ? Promise.reject(new Error("QUOTA_BYTES quota exceeded")) : void Object.assign(session, items)),
        remove: async () => void (session = {}),
      },
    },
    // Without an id there is no tab to paste into, which ends it there.
    tabs: { create: async ({ url }: { url: string }) => (opened.push(url), {}) },
  } as unknown as typeof chrome;
  const settle = () => new Promise((done) => setTimeout(done, 20));
  const send = (message: object) => new Promise((answer) => void (onMessage(message, {}, answer) === true || answer("ignored")));
  const ask = (id: string, chatId = "claude") => send({ type: "open-chat", request: { id, chatId, text: "x" } });
  const log = console.error;
  try {
    await import("../../src/background/index.ts");
    assert.equal(await send({ type: "show-in-panel" }), "ignored");

    // Waits for access. The user refusing one request must not drop a newer one.
    assert.equal(await ask("1"), true);
    assert.equal(await ask("2"), true);
    assert.equal(await send({ type: "cancel-chat", id: "1" }), true);
    assert.deepEqual([opened, session.pendingChat.id], [[], "2"]);
    assert.equal(await send({ type: "cancel-chat", id: "2" }), true);
    assert.deepEqual(session, {});

    // Once access is given it is delivered, once only.
    await ask("3");
    allowed = true;
    onAdded();
    onAdded();
    await settle();
    assert.deepEqual([opened, session], [["https://claude.ai/new"], {}]);
    assert.deepEqual(told, [{ type: "chat-failed", id: "3" }]);

    // With access from the start, the text is never stored. That must work even if nothing can be.
    failing = true;
    assert.equal(await ask("4", "gemini"), true);
    await settle();
    assert.deepEqual([opened.length, session], [2, {}]);
    allowed = false;
    console.error = () => {};
    assert.equal(await ask("5"), false);
    assert.equal(await ask("6", "nonsense"), false);
    failing = false;
    assert.equal(await ask("7"), true); // One failure does not hold up the next.

    session.pendingChat.since -= 6 * 60_000;
    allowed = true;
    onAdded();
    await settle();
    assert.deepEqual([opened.length, session], [2, {}]);
  } finally {
    console.error = log;
    globalThis.chrome = original;
  }
});

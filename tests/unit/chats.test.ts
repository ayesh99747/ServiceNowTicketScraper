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

test("opens the chat once access is given, once only, and not long after", async () => {
  type Listener = (value?: unknown) => void;
  let session: Record<string, unknown> = {};
  let allowed = false;
  let onMessage: Listener = () => {};
  let onAdded: Listener = () => {};
  const opened: string[] = [];
  const original = globalThis.chrome;
  globalThis.chrome = {
    runtime: { onMessage: { addListener: (listener: Listener) => (onMessage = listener) } },
    permissions: { onAdded: { addListener: (listener: Listener) => (onAdded = listener) }, contains: async () => allowed },
    storage: { session: { get: async () => session, set: async (items: object) => void Object.assign(session, items), remove: async () => void (session = {}) } },
    // Without an id there is no tab to paste into, which ends it there.
    tabs: { create: async ({ url }: { url: string }) => (opened.push(url), {}) },
  } as unknown as typeof chrome;
  const settle = () => new Promise((done) => setTimeout(done, 20));
  try {
    await import("../../src/background/index.ts");
    onMessage({ type: "show-in-panel" });
    onMessage({ type: "open-chat", chatId: "claude", text: "x" });
    await settle();
    assert.deepEqual([opened, Object.keys(session)], [[], ["pendingChat"]]);
    allowed = true;
    onAdded();
    onAdded();
    await settle();
    assert.deepEqual([opened, session], [["https://claude.ai/new"], {}]);
    session = { pendingChat: { chatId: "claude", text: "x", at: Date.now() - 6 * 60_000 } };
    onAdded();
    await settle();
    assert.deepEqual([opened.length, session], [1, {}]);
  } finally {
    globalThis.chrome = original;
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { deliver } from "../../src/background/deliver.ts";
import { showNote } from "../../src/background/paste.ts";
import { CHATS } from "../../src/shared/chats.ts";
import { CHAT } from "../../src/shared/limits.ts";

test("explains itself on every page it may reach, without repeating it at every look", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const original = globalThis.chrome;
  /** The page the tab is on. Null for a site that Chrome keeps it out of. */
  let page: string | null = "first";
  const notes: { page: string; message: string }[] = [];
  let refused = 0;
  globalThis.chrome = {
    tabs: { create: async () => ({ id: 1 }), get: async () => ({}) },
    scripting: {
      executeScript: async ({ func, args }: { func: unknown; args: [string] }) => {
        if (func === showNote && page === null) refused++;
        if (page === null) throw new Error("Cannot access contents of the page.");
        if (func !== showNote) return [{ frameId: 0, documentId: page, result: "missing" }];
        notes.push({ page, message: args[0] });
        return [];
      },
    },
  } as unknown as typeof chrome;
  const pass = async (ms: number) => {
    for (let passed = 0; passed < ms; passed += CHAT.poll) {
      t.mock.timers.tick(CHAT.poll);
      await new Promise((done) => setImmediate(done));
    }
  };
  try {
    const facts = { tables: ["incident"], redacted: false, privacy: false, workNotes: 0, reviewed: false };
    const done = deliver(CHATS[1]!, { id: "1", chatId: "claude", tabId: 2, text: "x", copied: true, rules: "", facts, last: null }, new AbortController().signal, async () => true);
    await new Promise((ready) => setImmediate(ready));
    await pass(CHAT.explainAfter - CHAT.poll);
    assert.equal(notes.length, 0);
    await pass(3 * CHAT.poll);
    assert.equal(notes.length, 1);
    // Again after a while, in case the page removed it.
    await pass(CHAT.explainAgain);
    assert.equal(notes.length, 2);

    page = null;
    await pass(30_000);
    assert.deepEqual([notes.length, refused], [2, 0]);
    // At once on the page after signing in.
    page = "second";
    await pass(2 * CHAT.poll);
    assert.deepEqual([notes.length, notes.at(-1)!.page], [3, "second"]);

    await pass(CHAT.giveUp);
    assert.equal(await done, "timed-out");
    assert.match(notes.at(-1)!.message, /could not be found\. It should be on your clipboard/);
    assert.ok(notes.length <= 4 + CHAT.giveUp / CHAT.explainAgain, `${notes.length} notes`);
  } finally {
    globalThis.chrome = original;
  }
});

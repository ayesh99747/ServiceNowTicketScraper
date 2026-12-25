import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { readPolicy } from "../../src/shared/policy/policy.ts";
import { loadPresets, savePresets } from "../../src/shared/presets.ts";
import { loadRedaction } from "../../src/shared/privacy/redact.ts";
import { onChangeElsewhere, read, remove, StorageError, write } from "../../src/shared/storage.ts";

const original = globalThis.chrome;
afterEach(() => void (globalThis.chrome = original));
const fail = (message: string) => async () => Promise.reject(new Error(message));
const stub = (local: object, managed: object = { get: async () => ({}) }) => void (globalThis.chrome = { storage: { local, managed } } as unknown as typeof chrome);

test("every failure arrives as an error with a message for the user", async () => {
  stub({ get: fail("IO error"), set: fail("QUOTA_BYTES quota exceeded") });
  await assert.rejects(read("local", "x"), (error) => error instanceof StorageError && /could not be read/.test(error.message));
  await assert.rejects(write("local", {}), /no room left/);
  await assert.rejects(savePresets({ table: "incident" }, []), StorageError);
  stub({ set: fail("IO error") });
  await assert.rejects(write("local", {}), /could not be saved/);
  // Such as when Chrome has just updated the extension.
  stub({});
  await assert.rejects(read("local", "x"), StorageError);
});
test("tells changes from elsewhere from its own", async () => {
  let tell: (changes: object) => void = () => {};
  let broken = false;
  const set = async () => {
    if (broken) throw new Error("IO error");
  };
  globalThis.chrome = { storage: { local: { set, remove: async () => {}, onChanged: { addListener: (listener: typeof tell) => (tell = listener) } } } } as unknown as typeof chrome;
  let count = 0;
  onChangeElsewhere(() => count++);
  const isForeign = (key: string, newValue?: unknown) => {
    const before = count;
    tell({ [key]: { newValue } });
    return count > before;
  };
  // News of two quick saves can come after both.
  await write("local", { a: { y: 1, x: [2] } });
  await write("local", { a: "second" });
  assert.deepEqual([isForeign("a", { x: [2], y: 1 }), isForeign("a", "second")], [false, false]);
  assert.equal(isForeign("a", "second"), true); // Once each.
  assert.equal(isForeign("b", 1), true);
  // Saving what is already there brings no news, which must not hide what comes after.
  await write("local", { a: "second" });
  await write("local", { a: "third" });
  assert.deepEqual([isForeign("a", "third"), isForeign("a", "second")], [false, true]);
  await remove("local", "a");
  assert.equal(isForeign("a"), false);
  broken = true;
  await assert.rejects(write("local", { a: 1 }), StorageError);
  assert.equal(isForeign("a", 1), true);
});
test("a policy that cannot be read is not taken for none, since it may enforce redaction", async () => {
  const get = async () => ({});
  stub({ get }, { get: fail("IO error") });
  await assert.rejects(loadRedaction({ table: "incident" }), /organisation's settings could not be read/);
  stub({ get }, { get: fail('"managed" is not available in this instance of Chrome') });
  assert.equal(await readPolicy("redaction"), undefined);
});
test("still offers presets from an old version when they cannot be moved", async () => {
  const preset = { id: "1", name: "Old", fields: null };
  stub({ get: async (keys: string | string[]) => (keys === "presets" ? { presets: [preset] } : {}), set: fail("IO error") });
  assert.deepEqual((await loadPresets({ table: "incident", instance: "a" }, "1")).map(({ name }) => name), ["Old"]);
});

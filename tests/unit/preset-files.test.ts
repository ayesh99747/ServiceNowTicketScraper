import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { defaultPreferences } from "../../src/shared/preferences.ts";
import { addPresets, readPresetFile, writePresetFile } from "../../src/shared/preset-files.ts";
import { applyPreset, loadPresets, savePresets, type Preset } from "../../src/shared/presets.ts";

const preset = (name: string, more: Partial<Preset> = {}): Preset => {
  const { activity, activityFilter, includeEmpty, includeLink, privacy, attachments } = defaultPreferences();
  return { id: name, name, fields: ["state"], activity, activityFilter, includeEmpty, includeLink, privacy, attachments, ...more };
};
const names = (presets: Preset[]) => presets.map(({ name }) => name);

test("what is exported can be imported", () => {
  const original = [preset("Reply"), preset("Everything", { fields: null, privacy: true })];
  const added = addPresets([], readPresetFile(writePresetFile("incident", original)));
  assert.deepEqual(added.map(({ id: _, ...rest }) => rest), original.map(({ id: _, ...rest }) => rest));
});
test("never replaces a preset, and skips an exact copy however often it is imported", () => {
  const incoming = readPresetFile(writePresetFile("incident", [preset("reply", { fields: ["number"] })]));
  const once = addPresets([preset("Reply")], incoming);
  assert.deepEqual(names(once), ["Reply", "reply (2)"]);
  assert.deepEqual(names(addPresets(once, incoming)), ["Reply", "reply (2)"]);
  const long = "x".repeat(40);
  assert.equal(addPresets([preset(long)], readPresetFile(writePresetFile("incident", [preset(long, { privacy: true })])))[1]!.name.length, 40);
});
test("refuses files that are not presets, or are damaged", () => {
  const file = (presets: unknown, more = {}) => JSON.stringify({ format: "record-to-markdown-presets", version: 1, presets, ...more });
  const good = { table: "incident", name: "A", fields: ["state"] };
  assert.equal(readPresetFile(file([good])).length, 1);
  for (const text of ["", "null", "[]", "{}", file([]), file([good], { version: 2 }), file([good, null]), file([{ ...good, table: "../x" }]), file([{ ...good, name: " " }]), file([{ ...good, fields: [1] }]), file([{ table: "incident", name: "A" }])])
    assert.throws(() => readPresetFile(text), Error, text);
  assert.ok(!("extra" in readPresetFile(file([{ ...good, extra: 1 }]))[0]!.choices));
});
test("a preset from before attachments leaves them out, unless it takes everything", () => {
  const { attachments: _, ...old } = preset("Old");
  assert.deepEqual([applyPreset(old).attachments, applyPreset({ ...old, fields: null }).attachments], [false, true]);
});

const original = globalThis.chrome;
afterEach(() => void (globalThis.chrome = original));
test("offers the organisation's presets for this table, and never saves them as the user's", async () => {
  const local: Record<string, unknown> = { "presets:incident": [preset("Mine")] };
  const policy = [{ table: "incident", name: "RCA", fields: ["cause"] }, { table: "problem", name: "Other" }, { name: "broken" }];
  globalThis.chrome = {
    storage: {
      managed: { get: async () => ({ presets: policy }) },
      local: { get: async () => local, set: async (items: object) => void Object.assign(local, items) },
    },
  } as unknown as typeof chrome;
  const loaded = await loadPresets({ table: "incident" });
  assert.deepEqual(loaded.map(({ name, managed }) => [name, managed]), [["RCA", true], ["Mine", undefined]]);
  assert.deepEqual(names(await savePresets({ table: "incident" }, [...loaded, preset("New")])), ["RCA", "Mine", "New"]);
  assert.deepEqual(names(local["presets:incident"] as Preset[]), ["Mine", "New"]);
});

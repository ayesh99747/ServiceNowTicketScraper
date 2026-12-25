import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { loadPins, savePins } from "../../src/shared/field-tools.ts";
import type { Place } from "../../src/shared/instances.ts";
import { defaultPreferences, loadPreferences, savePreferences } from "../../src/shared/preferences.ts";
import { capture, loadPresets, type Preset, savePresets } from "../../src/shared/presets.ts";
import { loadRedaction, saveSensitiveFields } from "../../src/shared/privacy/redact.ts";

const original = globalThis.chrome;
afterEach(() => void (globalThis.chrome = original));
function stub(local: Record<string, unknown> = {}) {
  const listOf = (keys: string | string[]) => [keys].flat();
  globalThis.chrome = {
    storage: {
      managed: { get: async () => ({}) },
      local: {
        get: async (keys?: string | string[]) => (keys ? Object.fromEntries(listOf(keys).filter((key) => key in local).map((key) => [key, local[key]])) : { ...local }),
        set: async (items: object) => void Object.assign(local, items),
        remove: async (keys: string | string[]) => listOf(keys).forEach((key) => delete local[key]),
      },
    },
  } as unknown as typeof chrome;
  return local;
}
const dev: Place = { table: "incident", instance: "dev1.example" };
const prod: Place = { table: "incident", instance: "prod.example" };
const preset = (name: string): Preset => ({ id: name, name, ...capture(defaultPreferences(), []) });
const names = (presets: Preset[]) => presets.map(({ name }) => name);

test("nothing set on one instance reaches another", async () => {
  const local = stub();
  await savePins(dev, ["number"]);
  await saveSensitiveFields(dev, ["caller_id"]);
  await savePresets(dev, [preset("Dev")]);
  await savePreferences(dev, { ...defaultPreferences(), includeLink: true });
  assert.deepEqual(Object.keys(local).toSorted(), ["pinned", "presets", "sensitive", "table"].map((kind) => `instance:dev1.example:${kind}:incident`));
  const read = async (place: Place) => [[...(await loadPins(place))], [...(await loadRedaction(place)).sensitiveFields], names(await loadPresets(place)), (await loadPreferences(place)).includeLink];
  assert.deepEqual(await read(dev), [["number"], ["caller_id"], ["Dev"], true]);
  assert.deepEqual(await read(prod), [[], [], [], false]);
});

test("starts from what all instances shared before, without changing it", async () => {
  const local = stub({ "pinned:incident": ["number"], "presets:incident": [preset("Old")], "sensitive:incident": ["caller_id"], "table:incident": { includeLink: true } });
  const original = structuredClone(local);
  assert.deepEqual([[...(await loadPins(dev))], names(await loadPresets(dev)), [...(await loadRedaction(dev)).sensitiveFields], (await loadPreferences(dev)).includeLink], [["number"], ["Old"], ["caller_id"], true]);
  await savePins(dev, []);
  await savePresets(dev, [...(await loadPresets(dev)), preset("Dev")]);
  // An empty choice is still a choice, not a reason to go back.
  assert.deepEqual([[...(await loadPins(dev))], [...(await loadPins(prod))]], [[], ["number"]]);
  assert.deepEqual([names(await loadPresets(dev)), names(await loadPresets(prod))], [["Dev", "Old"], ["Old"]]);
  for (const [key, value] of Object.entries(original)) assert.deepEqual(local[key], value, key);
});

test("still finds presets from before they were kept per table", async () => {
  const local = stub({ presets: [preset("Old")] });
  assert.deepEqual(names(await loadPresets(dev, "Old")), ["Old"]);
  assert.deepEqual([names(await loadPresets(prod)), Object.keys(local)], [["Old"], ["presets:incident"]]);
});

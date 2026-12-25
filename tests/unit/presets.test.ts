import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultPreferences, isSelected, setAllSelected, setSelected } from "../../src/shared/preferences.ts";
import { applyPreset, capture, differs, nameProblem, refresh, type Preset } from "../../src/shared/presets.ts";

const form = (...names: string[]) => names.map((name) => ({ name, label: name, section: "Main", value: "x" }));
const incident = form("number", "description", "cmdb_ci");
const only = (...names: string[]) => names.reduce((prefs, name) => setSelected(prefs, name, true), setAllSelected(defaultPreferences(), false));
const preset = (choices: ReturnType<typeof capture>, name = "A"): Preset => ({ id: name, name, ...choices });

test("a preset brings back fields, activity and options", () => {
  const chosen = { ...only("description"), privacy: true, activity: { ...defaultPreferences().activity, work_note: false } };
  const applied = applyPreset(preset(capture(chosen, incident)));
  assert.deepEqual(incident.filter(({ name }) => isSelected(applied, name)).map(({ name }) => name), ["description"]);
  assert.deepEqual([applied.privacy, applied.activity.work_note, applied.activity.comment], [true, false, true]);
});
test("never adds a field it has not seen, unless everything was selected", () => {
  const allButOne = preset(capture(setSelected(defaultPreferences(), "number", false), incident));
  assert.equal(isSelected(applyPreset(allButOne), "salary"), false);
  assert.equal(isSelected(applyPreset(preset(capture(defaultPreferences(), incident))), "new_field"), true);
});
test("updating it on another view keeps the fields that view lacks", () => {
  const original = preset(capture(only("description", "cmdb_ci"), incident));
  // Everything on this short form is selected, which must not turn into "every field".
  const updated = capture(setSelected(applyPreset(original), "cause", true), form("description", "cause"));
  assert.deepEqual(updated.fields, ["description", "cause", "cmdb_ci"]);
});
test("notices edits, and that they were undone", () => {
  const saved = preset(capture(only("description"), incident));
  const edited = setSelected(applyPreset(saved), "number", true);
  assert.equal(differs(edited, saved, incident), true);
  assert.equal(differs(setSelected(edited, "number", false), saved, incident), false);
  assert.equal(differs({ ...applyPreset(saved), includeLink: true }, saved, incident), true);
});
test("follows changes made elsewhere, but not over the user's own edits", () => {
  const before = applyPreset(preset(capture(only("number"), incident)));
  const now = [preset(capture(only("description"), incident))];
  assert.equal(isSelected(refresh(before, now), "description"), true);
  assert.equal(isSelected(refresh({ ...before, preset: { id: "A", edited: true } }, now), "description"), false);
  assert.equal(refresh(before, []).preset, undefined);
  assert.equal(isSelected(refresh(before, []), "number"), true);
});
test("requires a name of its own", () => {
  const saved = [preset(capture(only(), incident), "Troubleshooting")];
  assert.match(nameProblem("  ", saved)!, /Enter/);
  assert.match(nameProblem(" troubleshooting ", saved)!, /already exists/);
  assert.equal(nameProblem("troubleshooting", saved, "Troubleshooting"), null);
});
test("a field deselected on one view stays so when saved from a view that lacks it", () => {
  const original = preset(capture(only("description", "caller_id"), form("description", "caller_id")));
  const without = setSelected(applyPreset(original), "caller_id", false);
  assert.equal(differs(without, original, form("description")), true);
  assert.deepEqual(capture(without, form("description")).fields, ["description"]);
});
test("the same goes for a preset that takes everything", () => {
  const everything = preset(capture(defaultPreferences(), form("description", "caller_id")));
  const without = setSelected(applyPreset(everything), "caller_id", false);
  assert.equal(differs(without, everything, form("description")), true);
  assert.equal(isSelected(applyPreset(preset(capture(without, form("description")))), "caller_id"), false);
  // Ticking what this view has one by one does not take in fields of other views.
  const oneByOne = setSelected(setAllSelected(applyPreset(everything), false), "description", true);
  assert.equal(differs(oneByOne, everything, form("description")), true);
});

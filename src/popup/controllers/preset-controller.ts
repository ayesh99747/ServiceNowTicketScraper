import { defaultPreferences } from "../../shared/preferences.ts";
import { addPresets, readPresetFile, writePresetFile } from "../../shared/preset-files.ts";
import { applyPreset, capture, loadPresets, type Preset, savePresets } from "../../shared/presets.ts";
import { activePreset, replaceChoices, showPresets } from "./preferences-controller.ts";
import { setUpPresets } from "../components/preset-bar.ts";
import { type Current, session } from "../session/record-session.ts";

/** Saves presets for the record's table. False if the user has since moved on to another, which they are not for. */
async function save({ place }: Current, presets: Preset[]): Promise<boolean> {
  const saved = await savePresets(place, presets);
  if (!session.isAt(place)) return false;
  session.change({ presets: saved });
  return true;
}

async function importPresets(text: string): Promise<string> {
  const { current } = session;
  if (!current) return "Open a record first.";
  const { place } = current; // The user may move on while this runs.
  let here = 0;
  let elsewhere = 0;
  for (const [table, incoming] of Map.groupBy(readPresetFile(text), (preset) => preset.table)) {
    const at = { ...place, table };
    const existing = await loadPresets(at);
    const presets = await savePresets(at, addPresets(existing, incoming));
    const added = presets.length - existing.length;
    if (table === place.table) here = added;
    else elsewhere += added;
    if (session.isAt(at)) {
      session.change({ presets });
      showPresets();
    }
  }
  if (!here && !elsewhere) return "You already have these presets.";
  const others = `${elsewhere} for other tables`;
  return here ? `Imported ${here}${elsewhere ? `, and ${others}` : ""}` : `Imported ${others}`;
}

export function setUpPresetActions(): void {
  setUpPresets({
    choose(id) {
      const preset = session.current?.presets.find((candidate) => candidate.id === id);
      session.clearNarrowing();
      replaceChoices(preset ? applyPreset(preset) : defaultPreferences());
    },
    async create(name) {
      const { current } = session;
      if (!current) return;
      const preset = { id: crypto.randomUUID(), name, ...capture(current.prefs, current.record.fields) };
      if (await save(current, [...current.presets, preset])) replaceChoices(applyPreset(preset));
    },
    async update() {
      const { current } = session;
      const active = current && activePreset(current);
      if (!active) return;
      const preset = { ...active, ...capture(current.prefs, current.record.fields) };
      if (await save(current, current.presets.map((other) => (other.id === preset.id ? preset : other)))) replaceChoices(applyPreset(preset));
    },
    async rename(name) {
      const { current } = session;
      if (!current) return;
      const id = current.prefs.preset?.id;
      if (await save(current, current.presets.map((preset) => (preset.id === id ? { ...preset, name } : preset)))) showPresets();
    },
    async remove() {
      const { current } = session;
      if (!current) return;
      const id = current.prefs.preset?.id;
      if (await save(current, current.presets.filter((preset) => preset.id !== id))) replaceChoices(defaultPreferences());
    },
    exportFile() {
      const { current } = session;
      if (!current) return;
      const { table } = current.record;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([writePresetFile(table, current.presets.filter(({ managed }) => !managed))], { type: "application/json" }));
      link.download = `${table}-presets.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    },
    importFile: importPresets,
  });
}

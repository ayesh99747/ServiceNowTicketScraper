import { loadSetting, type Place, saveSetting } from "./instances.ts";
import { setSelected, type TablePreferences } from "./preferences.ts";
import type { ExtractedField } from "./types.ts";

/** Ignores case and accents, so that "resume" finds "Résumé". */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Whether every word typed appears in the field's label, technical name or section. */
export function matchesSearch({ label, name, section }: ExtractedField, query: string): boolean {
  const text = plain(`${label} ${name} ${section}`);
  return plain(query).split(/\s+/).every((word) => text.includes(word));
}

/** Selects fields with a value and deselects empty ones. What the page has not loaded is unknown, so it stays as it is. */
export function selectPopulated(prefs: TablePreferences, fields: ExtractedField[]): TablePreferences {
  return fields.reduce((next, { name, value, unread }) => (unread ? next : setSelected(next, name, value !== "")), prefs);
}

/** Pins are kept apart from the selection, so that switching preset does not move fields around. */
export const loadPins = async (place: Place) => new Set((await loadSetting<string[]>("pinned", place)).value);
export const savePins = (place: Place, names: Iterable<string>) => saveSetting("pinned", place, [...names]);

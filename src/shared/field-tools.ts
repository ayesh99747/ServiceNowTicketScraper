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
const pinsKey = (table: string) => `pinned:${table}`;

export async function loadPins(table: string): Promise<Set<string>> {
  const key = pinsKey(table);
  return new Set((await chrome.storage.local.get<Record<string, string[] | undefined>>(key))[key]);
}
export const savePins = (table: string, names: Iterable<string>) => chrome.storage.local.set({ [pinsKey(table)]: [...names] });

import { defaultPreferences, isSelected, type TablePreferences } from "./preferences.ts";
import type { ActivityKind, ExtractedField } from "./types.ts";

/**
 * A named set of choices for one table. Holds field names and toggles only, never values.
 *
 * Fields are listed by name, so one that a preset has never seen is left out rather than exported
 * by surprise. `null` means every field, for presets saved with everything selected.
 */
export interface Preset {
  id: string;
  name: string;
  fields: string[] | null;
  activity: Record<ActivityKind, boolean>;
  includeEmpty: boolean;
  includeLink: boolean;
  privacy: boolean;
}
type Choices = Omit<Preset, "id" | "name">;

export const MAX_NAME_LENGTH = 40;

/** Captures the current choices. Fields chosen before, or named by `current`, are kept if this form lacks them. */
export function capture(prefs: TablePreferences, onForm: ExtractedField[], current?: Preset): Choices {
  const names = new Set(onForm.map((field) => field.name));
  const selected = [...names].filter((name) => isSelected(prefs, name));
  const chosenBefore = Object.keys(prefs.exceptions).filter((name) => prefs.exceptions[name]);
  const elsewhere = [...new Set([...(current?.fields ?? []), ...chosenBefore])].filter((name) => !names.has(name));
  const everything = prefs.selectByDefault && selected.length === names.size;
  const { activity, includeEmpty, includeLink, privacy } = prefs;
  return { fields: everything ? null : [...selected, ...elsewhere], activity: { ...activity }, includeEmpty, includeLink, privacy };
}

export function applyPreset(preset: Preset): TablePreferences {
  const defaults = defaultPreferences();
  return {
    selectByDefault: preset.fields === null,
    exceptions: Object.fromEntries((preset.fields ?? []).map((name) => [name, true])),
    activity: { ...defaults.activity, ...preset.activity },
    includeEmpty: preset.includeEmpty ?? defaults.includeEmpty,
    includeLink: preset.includeLink ?? defaults.includeLink,
    privacy: preset.privacy ?? defaults.privacy,
    preset: { id: preset.id, edited: false },
  };
}

/** Whether the choices would export something different from the preset on this form. */
export function differs(prefs: TablePreferences, preset: Preset, onForm: ExtractedField[]): boolean {
  const original = applyPreset(preset);
  return (
    onForm.some(({ name }) => isSelected(prefs, name) !== isSelected(original, name)) ||
    (Object.keys(original.activity) as ActivityKind[]).some((kind) => prefs.activity[kind] !== original.activity[kind]) ||
    (["includeEmpty", "includeLink", "privacy"] as const).some((option) => prefs[option] !== original[option])
  );
}

/** Drops a reference to a deleted preset, and reapplies one that was not edited. */
export function refresh(prefs: TablePreferences, presets: Preset[]): TablePreferences {
  if (!prefs.preset) return prefs;
  const preset = presets.find(({ id }) => id === prefs.preset!.id);
  if (!preset) return { ...prefs, preset: undefined };
  return prefs.preset.edited ? prefs : applyPreset(preset);
}

/** What is wrong with a name, or null if it can be used. `ownId` is the preset being renamed. */
export function nameProblem(name: string, presets: { id: string; name: string }[], ownId?: string, kind = "preset"): string | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return "Enter a name.";
  return presets.some((preset) => preset.id !== ownId && preset.name.toLowerCase() === wanted) ? `A ${kind} with this name already exists.` : null;
}

const storageKey = (table: string) => `presets:${table}`;
/** Version 1.3.0 kept one list for all tables. */
const SHARED_KEY = "presets";

/** `inUse` is the preset this table's saved choices came from, if any. */
export async function loadPresets(table: string, inUse?: string): Promise<Preset[]> {
  const key = storageKey(table);
  const stored = await chrome.storage.local.get<Record<string, Preset[] | undefined>>([key, SHARED_KEY]);
  const own = stored[key] ?? [];
  const shared = stored[SHARED_KEY];
  // The old list does not say where its presets were made. The first table found using one gets them all.
  if (!shared?.some(({ id }) => id === inUse)) return own;
  const all = await savePresets(table, [...own, ...shared]);
  await chrome.storage.local.remove(SHARED_KEY);
  return all;
}

export async function savePresets(table: string, presets: Preset[]): Promise<Preset[]> {
  const sorted = presets.toSorted((a, b) => a.name.localeCompare(b.name));
  await chrome.storage.local.set({ [storageKey(table)]: sorted });
  return sorted;
}

import { defaultPreferences, isSelected, type TablePreferences } from "./preferences.ts";
import type { ActivityKind, ExtractedField } from "./types.ts";

/**
 * A named set of choices, usable on any table. Holds field names and toggles only, never values.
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

/** Brings a table's saved choices up to date with presets changed or deleted since. */
export function refresh(prefs: TablePreferences, presets: Preset[]): TablePreferences {
  if (!prefs.preset) return prefs;
  const preset = presets.find(({ id }) => id === prefs.preset!.id);
  if (!preset) return { ...prefs, preset: undefined };
  return prefs.preset.edited ? prefs : applyPreset(preset);
}

/** What is wrong with a name, or null if it can be used. `ownId` is the preset being renamed. */
export function nameProblem(name: string, presets: Preset[], ownId?: string): string | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return "Enter a name.";
  return presets.some((preset) => preset.id !== ownId && preset.name.toLowerCase() === wanted) ? "A preset with this name already exists." : null;
}

const STORAGE_KEY = "presets";

export async function loadPresets(): Promise<Preset[]> {
  return ((await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY] as Preset[] | undefined) ?? [];
}

export async function savePresets(presets: Preset[]): Promise<Preset[]> {
  const sorted = presets.toSorted((a, b) => a.name.localeCompare(b.name));
  await chrome.storage.local.set({ [STORAGE_KEY]: sorted });
  return sorted;
}

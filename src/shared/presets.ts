import { type ActivityFilter, defaultPreferences, isSelected, LIMITS, PERIODS, type TablePreferences } from "./preferences.ts";
import { loadSetting, type Place, saveSetting } from "./instances.ts";
import { SAVED } from "./limits.ts";
import { listOf, propertiesOf, readPolicy } from "./policy/policy.ts";
import { read, remove } from "./storage.ts";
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
  /** Missing from presets made before activity could be filtered. */
  activityFilter?: ActivityFilter;
  includeEmpty: boolean;
  includeLink: boolean;
  privacy: boolean;
  /** Missing from presets made before attachments could be read. */
  attachments?: boolean;
  /** Set by the organisation's policy, so it cannot be changed here. */
  managed?: true;
}
export type Choices = Omit<Preset, "id" | "name" | "managed">;

/** Captures the current choices, including those about fields this form lacks. */
export function capture(prefs: TablePreferences, onForm: ExtractedField[]): Choices {
  const names = new Set(onForm.map((field) => field.name));
  const selected = [...names].filter((name) => isSelected(prefs, name));
  // A preset in use was turned into exceptions, so a field of it that is no longer here was deselected.
  const elsewhere = Object.keys(prefs.exceptions).filter((name) => prefs.exceptions[name] && !names.has(name));
  const everything = prefs.selectByDefault && !Object.values(prefs.exceptions).includes(false);
  const { activity, activityFilter, includeEmpty, includeLink, privacy, attachments } = prefs;
  return { fields: everything ? null : [...selected, ...elsewhere], activity: { ...activity }, activityFilter: { ...activityFilter }, includeEmpty, includeLink, privacy, attachments };
}

export function applyPreset(preset: Preset): TablePreferences {
  const defaults = defaultPreferences();
  return {
    selectByDefault: preset.fields === null,
    exceptions: Object.fromEntries((preset.fields ?? []).map((name) => [name, true])),
    activity: { ...defaults.activity, ...preset.activity },
    activityFilter: { ...defaults.activityFilter, ...preset.activityFilter },
    includeEmpty: preset.includeEmpty ?? defaults.includeEmpty,
    includeLink: preset.includeLink ?? defaults.includeLink,
    privacy: preset.privacy ?? defaults.privacy,
    // As with a field it has never seen, only a preset for everything includes them unasked.
    attachments: preset.attachments ?? preset.fields === null,
    preset: { id: preset.id, edited: false },
  };
}

/** Whether the choices differ from the preset, on this form or in a field it lacks. */
export function differs(prefs: TablePreferences, preset: Preset, onForm: ExtractedField[]): boolean {
  const original = applyPreset(preset);
  const names = new Set([...onForm.map(({ name }) => name), ...Object.keys(prefs.exceptions), ...Object.keys(original.exceptions)]);
  return (
    // Everything was deselected at some point, so fields not seen yet would now be left out.
    (original.selectByDefault && !prefs.selectByDefault) ||
    [...names].some((name) => isSelected(prefs, name) !== isSelected(original, name)) ||
    (Object.keys(original.activity) as ActivityKind[]).some((kind) => prefs.activity[kind] !== original.activity[kind]) ||
    (Object.keys(original.activityFilter) as (keyof ActivityFilter)[]).some((key) => prefs.activityFilter[key] !== original.activityFilter[key]) ||
    (["includeEmpty", "includeLink", "privacy", "attachments"] as const).some((option) => prefs[option] !== original[option])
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

/** Version 1.3.0 kept one list for all tables. */
const SHARED_KEY = "presets";

const TABLE_NAME = /^[a-z][a-z0-9_]{0,79}$/i;

/** Reads a preset written outside the extension, or returns null. Takes only what it knows, and only if it is well formed. */
export function parsePreset(raw: unknown): { table: string; name: string; choices: Choices } | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { table, name, fields = null, activity, activityFilter, ...options } = raw as Record<string, unknown>;
  if (typeof table !== "string" || !TABLE_NAME.test(table) || typeof name !== "string" || !name.trim()) return null;
  if (fields !== null && !(Array.isArray(fields) && fields.length <= SAVED.fieldsPerPreset && fields.every((field) => typeof field === "string" && field.length <= 200))) return null;
  const defaults = defaultPreferences();
  const flag = (from: unknown, key: string, otherwise: boolean) => {
    const value = (from as Record<string, unknown> | null | undefined)?.[key];
    return typeof value === "boolean" ? value : otherwise;
  };
  const { since, limit } = propertiesOf(activityFilter);
  const kinds = Object.keys(defaults.activity) as ActivityKind[];
  return {
    table: table.toLowerCase(),
    name: name.trim().replace(/\s+/g, " ").slice(0, SAVED.nameLength),
    choices: {
      fields: fields && [...new Set(fields as string[])],
      activity: Object.fromEntries(kinds.map((kind) => [kind, flag(activity, kind, defaults.activity[kind])])) as Record<ActivityKind, boolean>,
      activityFilter: {
        since: PERIODS.find((period) => period === since) ?? "all",
        limit: LIMITS.find((count) => count === limit) ?? 0,
        hideAutomated: flag(activityFilter, "hideAutomated", false),
        hideRepeats: flag(activityFilter, "hideRepeats", false),
        onlyWithFiles: flag(activityFilter, "onlyWithFiles", false),
      },
      includeEmpty: flag(options, "includeEmpty", defaults.includeEmpty),
      includeLink: flag(options, "includeLink", defaults.includeLink),
      privacy: flag(options, "privacy", defaults.privacy),
      attachments: flag(options, "attachments", fields === null),
    },
  };
}

/** Presets the organisation provides through Chrome's enterprise policy. */
async function loadManaged(table: string): Promise<Preset[]> {
  const presets = listOf(await readPolicy("presets")).map(parsePreset).filter((preset) => preset?.table === table);
  const byId = new Map(presets.map((preset) => [`managed:${preset!.name.toLowerCase()}`, preset!]));
  return byName([...byId].map(([id, { name, choices }]) => ({ id, name, ...choices, managed: true as const })));
}

const byName = (presets: Preset[]) => presets.toSorted((a, b) => a.name.localeCompare(b.name));

/** `inUse` is the preset this table's saved choices came from, if any. */
export async function loadPresets(place: Place, inUse?: string): Promise<Preset[]> {
  const saved = await loadSetting<Preset[]>("presets", place);
  const own = [...(await loadManaged(place.table)), ...(saved.value ?? [])];
  if (saved.own) return own;
  const shared = (await read<Record<string, Preset[]>>("local", SHARED_KEY))[SHARED_KEY];
  // The old list does not say where its presets were made. The first table found using one gets them all.
  if (!shared?.some(({ id }) => id === inUse)) return own;
  const all = [...own, ...shared];
  try {
    const saved = await savePresets({ table: place.table }, all);
    await remove("local", SHARED_KEY);
    return saved;
  } catch {
    return all; // The old list is still there, so this is tried again next time.
  }
}

/** Saves the user's own, and returns them after the organisation's. */
export async function savePresets(place: Place, presets: Preset[]): Promise<Preset[]> {
  const own = byName(presets.filter((preset) => !preset.managed));
  await saveSetting("presets", place, own);
  return [...presets.filter((preset) => preset.managed), ...own];
}

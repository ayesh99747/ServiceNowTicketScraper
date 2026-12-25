import type { ActivityKind, ExtractedField } from "./types.ts";

/**
 * Per-table choices. Holds field names and toggles only, never values from a record.
 *
 * A default plus exceptions, rather than a list of selected names, so that a field which
 * appears later (another view, a UI policy) follows the user's last Select/Deselect All.
 */
export interface TablePreferences {
  selectByDefault: boolean;
  exceptions: Record<string, boolean>;
  activity: Record<ActivityKind, boolean>;
  includeEmpty: boolean;
  includeLink: boolean;
  /** Names of attached files. */
  attachments: boolean;
  /** Leaves out what identifies the record, and activity that repeats field values. */
  privacy: boolean;
  /** The preset these choices came from, and whether they have been changed since. */
  preset?: { id: string; edited: boolean } | undefined;
}

export function defaultPreferences(): TablePreferences {
  return {
    selectByDefault: true,
    exceptions: {},
    activity: { comment: true, work_note: true, field_change: true, email: true, other: true },
    includeEmpty: false,
    includeLink: false,
    attachments: true,
    privacy: false,
  };
}

export function isSelected(prefs: TablePreferences, fieldName: string): boolean {
  return Object.hasOwn(prefs.exceptions, fieldName)
    ? prefs.exceptions[fieldName]!
    : prefs.selectByDefault;
}

export function setSelected(prefs: TablePreferences, fieldName: string, selected: boolean): TablePreferences {
  const exceptions = { ...prefs.exceptions };
  if (selected === prefs.selectByDefault) delete exceptions[fieldName];
  else exceptions[fieldName] = selected;
  return { ...prefs, exceptions };
}

export function setAllSelected(prefs: TablePreferences, selected: boolean): TablePreferences {
  return { ...prefs, selectByDefault: selected, exceptions: {} };
}

export function selectedFields(prefs: TablePreferences, fields: ExtractedField[]): ExtractedField[] {
  return fields.filter((field) => isSelected(prefs, field.name));
}

/** Entries of an unrecognised type may be field changes, so privacy mode treats them as such. */
const REVEALS_FIELDS: ActivityKind[] = ["field_change", "other"];
export const isWithheldByPrivacy = (prefs: TablePreferences, kind: ActivityKind) => prefs.privacy && REVEALS_FIELDS.includes(kind);
export const includesActivity = (prefs: TablePreferences, kind: ActivityKind) => prefs.activity[kind] && !isWithheldByPrivacy(prefs, kind);

const storageKey = (table: string) => `table:${table}`;

export async function loadPreferences(table: string): Promise<TablePreferences> {
  const key = storageKey(table);
  const stored = (await chrome.storage.local.get(key))[key] as Partial<TablePreferences> | undefined;
  const defaults = defaultPreferences();
  // Choices from before attachments could be read must not start exporting them, unless they were to export everything.
  const attachments = stored?.attachments ?? stored?.selectByDefault ?? defaults.attachments;
  return { ...defaults, ...stored, attachments, activity: { ...defaults.activity, ...stored?.activity } };
}

export async function savePreferences(table: string, prefs: TablePreferences): Promise<void> {
  await chrome.storage.local.set({ [storageKey(table)]: prefs });
}

import { noFilter } from "./preferences.ts";
import { SAVED } from "./limits.ts";
import { type Choices, parsePreset, type Preset } from "./presets.ts";

const FORMAT = "record-to-markdown-presets";
const VERSION = 1;

/** Field names and toggles, like the presets themselves. Never values from a record. */
export function writePresetFile(table: string, presets: Preset[]): string {
  const listed = presets.map(({ id: _id, managed: _managed, ...preset }) => ({ table, ...preset }));
  return `${JSON.stringify({ format: FORMAT, version: VERSION, presets: listed }, null, 2)}\n`;
}

export interface FilePreset {
  table: string;
  name: string;
  choices: Choices;
}

/** Throws an error whose message is meant for the user. */
export function readPresetFile(text: string): FilePreset[] {
  let file: { format?: unknown; version?: unknown; presets?: unknown } | null;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error("This is not a preset file.");
  }
  if (file?.format !== FORMAT || !Array.isArray(file.presets)) throw new Error("This is not a preset file.");
  if (file.version !== VERSION) throw new Error("This file is from a newer version of the extension.");
  if (file.presets.length > SAVED.presetsPerFile) throw new Error(`This file has more than ${SAVED.presetsPerFile} presets.`);
  // Without a list of fields a preset selects them all, which should be said rather than assumed.
  const presets = file.presets.map((raw) => (raw && typeof raw === "object" && "fields" in raw ? parsePreset(raw) : null));
  if (!presets.length) throw new Error("This file has no presets.");
  if (presets.includes(null)) throw new Error("This file is damaged, so nothing was imported.");
  return presets as FilePreset[];
}

const sameChoices = (a: Choices, b: Choices) => {
  const key = ({ fields, activity, activityFilter, includeEmpty, includeLink, privacy, attachments }: Choices) =>
    JSON.stringify([fields && fields.toSorted(), Object.entries(activity).toSorted(), Object.entries({ ...noFilter(), ...activityFilter }).toSorted(), !!includeEmpty, !!includeLink, !!privacy, attachments ?? fields === null]);
  return key(a) === key(b);
};

/** Adds presets to one table's. Never replaces one: a name in use gets a number, and an exact copy is skipped. */
export function addPresets(existing: Preset[], incoming: FilePreset[]): Preset[] {
  const all = [...existing];
  const find = (name: string) => all.find((preset) => preset.name.toLowerCase() === name.toLowerCase());
  for (const { name, choices } of incoming) {
    let free = name;
    let taken = find(free);
    for (let n = 2; taken && !sameChoices(taken, choices); n++) {
      const suffix = ` (${n})`;
      free = name.slice(0, SAVED.nameLength - suffix.length) + suffix;
      taken = find(free);
    }
    if (!taken) all.push({ id: crypto.randomUUID(), name: free, ...choices });
  }
  return all;
}

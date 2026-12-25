import { read, write } from "./storage.ts";

/** Where a table's settings are kept. Every ServiceNow instance has its own, which never affect another's. */
export interface Place {
  table: string;
  /** Host name of the instance. Left out only for settings from version 1.8.0 and before, which all instances shared. */
  instance?: string;
}
type Kind = "table" | "presets" | "sensitive" | "pinned";

const keyOf = (kind: Kind, { table, instance }: Place) => `${instance === undefined ? "" : `instance:${instance}:`}${kind}:${table}`;

/**
 * Until something is changed on an instance, it starts from what was shared before. Nothing is written there
 * any more, so that is only ever a starting point. `own` says whether the instance has a value of its own.
 */
export async function loadSetting<T>(kind: Kind, place: Place): Promise<{ value: T | undefined; own: boolean }> {
  const key = keyOf(kind, place);
  const before = keyOf(kind, { table: place.table });
  const stored = await read<Record<string, T>>("local", [key, before]);
  return stored[key] === undefined ? { value: stored[before], own: false } : { value: stored[key], own: true };
}
export const saveSetting = (kind: Kind, place: Place, value: unknown): Promise<void> => write("local", { [keyOf(kind, place)]: value });

import { hasTable, propertiesOf, readPolicy, tablesOf } from "./policy.ts";

/** Tables whose records the organisation does not let users copy, by name or with *. Separate from the rules for AI chats. */
export async function loadUncopyable(): Promise<string[]> {
  const given = await readPolicy("copy");
  if (given === undefined) return [];
  // As with the other rules, a mistake makes it stricter.
  return typeof given === "object" && given !== null && !Array.isArray(given) ? tablesOf(propertiesOf(given)["blockedTables"]) : ["*"];
}
export const isCopyable = (table: string, uncopyable: string[]) => !hasTable(uncopyable, table);

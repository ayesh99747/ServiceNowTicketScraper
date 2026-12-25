import { StorageError } from "../storage.ts";

/** What Chrome says, word for word, in a build that has no policies at all. It gives no other sign of that. */
const NO_POLICIES = '"managed" is not available in this instance of Chrome';

/** Reads one of the settings an organisation makes through Chrome's enterprise policy. Undefined without one. */
export async function readPolicy(name: "presets" | "prompts" | "redaction" | "aiProviders" | "copy"): Promise<unknown> {
  try {
    return (await chrome.storage.managed.get<Record<string, unknown>>(name))[name];
  } catch (cause) {
    if (cause instanceof Error && cause.message === NO_POLICIES) return undefined;
    // Anything else may pass, or hide a policy. Going on without it could turn off redaction that the organisation enforces.
    throw new StorageError("Your organisation's settings could not be read.", { cause });
  }
}

/** Matches a table or column name, where * stands for anything. */
export const wildcard = (name: string) => new RegExp(`^${name.split("*").map((part) => part.replace(/\W/g, "\\$&")).join(".*")}$`, "i");

/** Policies are written by hand, so nothing about their shape can be taken for granted. */
export const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const textsOf = (value: unknown): string[] => listOf(value).filter((item) => typeof item === "string");
export const propertiesOf = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

/** A list of tables. One that is not a list counts as all of them, since a mistake must not allow what it was meant to rule out. */
export const tablesOf = (value: unknown): string[] => (value === undefined || Array.isArray(value) ? textsOf(value).map((name) => name.trim()).filter(Boolean) : ["*"]);
/** A table without a name could be any of them. */
export const hasTable = (tables: string[], table: string): boolean => tables.some((name) => !table || wildcard(name).test(table));

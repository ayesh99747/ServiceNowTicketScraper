import { StorageError } from "./storage.ts";

/** Reads one of the settings an organisation makes through Chrome's enterprise policy. Undefined without one. */
export async function readPolicy(name: "presets" | "prompts" | "redaction"): Promise<unknown> {
  try {
    return (await chrome.storage.managed.get<Record<string, unknown>>(name))[name];
  } catch (cause) {
    // Some builds of Chrome have no policies at all.
    if (/not (?:available|supported)/i.test(String(cause))) return undefined;
    // Going on without it could turn off redaction that the organisation enforces.
    throw new StorageError("Your organisation's settings could not be read.", { cause });
  }
}

/** Policies are written by hand, so nothing about their shape can be taken for granted. */
export const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const textsOf = (value: unknown): string[] => listOf(value).filter((item) => typeof item === "string");
export const propertiesOf = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

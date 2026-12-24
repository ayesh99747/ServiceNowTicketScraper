import type { RecordSnapshot } from "../../shared/types.ts";
import type { ExtractionAdapter } from "./adapter.ts";
import { classicAdapter } from "./classic/index.ts";

/** Tried in order; the first to find a record wins. */
const adapters: ExtractionAdapter[] = [classicAdapter];

export function extractRecord(doc: Document): RecordSnapshot | null {
  for (const adapter of adapters) {
    const snapshot = adapter.extract(doc);
    if (snapshot) return snapshot;
  }
  return null;
}

/** Lets the popup explain itself on an interface we recognise but cannot read yet. */
export function unsupportedInterface({ pathname }: Location): string | null {
  const isNextExperienceApp = pathname.startsWith("/now/") && !pathname.startsWith("/now/nav/");
  return isNextExperienceApp ? "Workspace" : null;
}

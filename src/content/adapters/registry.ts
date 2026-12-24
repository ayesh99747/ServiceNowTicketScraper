import type { RecordSnapshot } from "../../shared/types.ts";
import type { ExtractionAdapter } from "./adapter.ts";
import { classicAdapter } from "./classic/index.ts";
import { workspaceAdapter } from "./workspace/index.ts";

/** Tried in order; the first to find a record wins. */
const adapters: ExtractionAdapter[] = [classicAdapter, workspaceAdapter];

export function extractRecord(doc: Document): RecordSnapshot | null {
  for (const adapter of adapters) {
    const snapshot = adapter.extract(doc);
    if (snapshot) return snapshot;
  }
  return null;
}

export async function loadRest(doc: Document, onProgress: () => void, signal: AbortSignal): Promise<void> {
  const adapter = adapters.find((candidate) => candidate.extract(doc));
  await adapter?.loadRest?.(doc, onProgress, signal);
}

/** Workspace records spread over tabs, and only the open one is in the page. */
export function emptyPageHint({ pathname }: Location): string | null {
  return pathname.startsWith("/now/") && pathname.includes("/record/")
    ? "Workspaces often open on an Overview tab, which has no form. Click the tab that shows the record's fields, usually called Details. If it is still loading, it will appear here when it is ready."
    : null;
}

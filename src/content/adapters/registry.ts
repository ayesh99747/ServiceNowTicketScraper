import type { RecordSnapshot } from "../../shared/types.ts";
import { inOneScan } from "../dom.ts";
import type { ExtractionAdapter, LoadOutcome } from "./adapter.ts";
import { classicAdapter } from "./classic/index.ts";
import { workspaceAdapter } from "./workspace/index.ts";
import { isRecordPage } from "./workspace/record.ts";

/** Tried in order; the first to find a record wins. */
const adapters: ExtractionAdapter[] = [classicAdapter, workspaceAdapter];

export function extractRecord(doc: Document): RecordSnapshot | null {
  for (const adapter of adapters) {
    const snapshot = adapter.extract(doc);
    if (snapshot) return snapshot;
  }
  return null;
}

export async function loadRest(doc: Document, onProgress: () => void, signal: AbortSignal): Promise<LoadOutcome> {
  const adapter = inOneScan(doc, () => adapters.find((candidate) => candidate.extract(doc)));
  return (await adapter?.loadRest?.(doc, onProgress, signal)) ?? "cannot-scroll";
}

/** Workspace records spread over tabs, and only the open one is sure to be in the page. */
export function emptyPageHint(doc: Document): string | null {
  return isRecordPage(doc)
    ? "Workspaces often open on an Overview tab, which has no form. Click the tab that shows the record's fields, usually called Details. If it is still loading, it will appear here when it is ready."
    : null;
}

export { unopenedFormTab } from "./workspace/record.ts";

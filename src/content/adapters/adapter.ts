import type { RecordSnapshot } from "../../shared/types.ts";

/**
 * Knows how to read records from one ServiceNow interface.
 *
 * Adapters must only read. They run in every frame of the tab and again after each page change, so
 * they must not click, focus, scroll, fetch, or keep record data between calls.
 */
export interface ExtractionAdapter {
  readonly id: string;
  /** The record shown in this document, or null if this interface is not showing one here. */
  extract(doc: Document): RecordSnapshot | null;
}

import type { RecordSnapshot } from "../../shared/types.ts";

/** How loading the rest of a record ended. Only `end` says that all of the activity was seen. */
export type LoadOutcome = "end" | "cannot-scroll" | "timed-out" | "cancelled" | "record-changed";

/**
 * Knows how to read records from one ServiceNow interface.
 *
 * `extract` runs in every frame of the tab and again after each page change, so it must only read:
 * no clicking, focusing, scrolling or fetching, and no record data kept between calls.
 */
export interface ExtractionAdapter {
  readonly id: string;
  /** The record shown in this document, or null if this interface is not showing one here. */
  extract(doc: Document): RecordSnapshot | null;
  /**
   * For interfaces that load parts of a record only when they are scrolled into view. Runs only when
   * the user asks. It may scroll, and must put the page back as it was, but do nothing else to it.
   * Stops if the page moves on to another record.
   * Calls `onProgress` after each step, because what was loaded may be dropped again once out of view.
   */
  loadRest?(doc: Document, onProgress: () => void, signal: AbortSignal): Promise<LoadOutcome>;
}

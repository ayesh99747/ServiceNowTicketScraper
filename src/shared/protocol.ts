import type { RecordSnapshot } from "./types.ts";

export const PORT_NAME = "record-snapshots";

/** Sent by the content script in each frame, once on connect and again whenever its result changes. */
export interface FrameReport {
  snapshot: RecordSnapshot | null;
  /** False for frames with no size, which the user cannot see. */
  visible: boolean;
  /** Name of a recognised interface that has no adapter yet. */
  unsupportedInterface: string | null;
}

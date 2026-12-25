import type { RecordSnapshot } from "./types.ts";

/** Why loading the rest of a record ended early. */
export type StopReason = "cancelled" | "timed-out" | "failed";

export const PORT_NAME = "record-snapshots";

/** Sent by the content script in each frame, once on connect and again whenever its result changes. */
export interface FrameReport {
  /** Which load of which page this is, unique across tabs. Added on arrival, since a page cannot know it. */
  documentId?: string;
  snapshot: RecordSnapshot | null;
  /** Reading the page went wrong, as opposed to finding no record on it. */
  failed: boolean;
  /** Host name of the page, or empty for a frame that has none of its own. */
  instance: string;
  /** False for frames with no size, which the user cannot see. */
  visible: boolean;
  /** What the user can do when no record was found, if the page gives a clue. */
  hint: string | null;
  /** Whether the record's form is on a tab that can be opened for the user. */
  canOpenForm: boolean;
  /** Whether a "load the rest" request is running. */
  loadingRest: boolean;
  /** Why the last such request for this record ended early, if it did. */
  stoppedLoading: StopReason | null;
}

/** Sent by a popup as it opens. A panel pinned in the same window answers true and takes over. */
export interface PanelRequest {
  type: "show-in-panel";
  windowId: number;
}

/** Sent by the popup when the user asks for the parts of the record the page has not loaded. */
export interface LoadRestRequest {
  type: "load-rest";
}
/** Ends that early. What was loaded is kept. */
export interface CancelLoadRequest {
  type: "cancel-load";
}

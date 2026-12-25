import { recordWarnings } from "../../shared/export/export.ts";
import { loadProgress } from "../../shared/activity/load-progress.ts";
import type { TablePreferences } from "../../shared/preferences.ts";
import type { StopReason } from "../../shared/protocol.ts";
import type { RecordSnapshot } from "../../shared/types.ts";
import { $, element } from "../dom.ts";

export interface PageStatus {
  loading: boolean;
  /** Why the last attempt ended early, if it did. */
  stopped: StopReason | null;
  /** The form is on another tab of the page, which the user can open from here. */
  canOpenForm: boolean;
}
let status: PageStatus = { loading: false, stopped: null, canOpenForm: false };
/** Kept for `renderNotice`, which also runs when only the user's choices change. */
export const showPageStatus = (next: PageStatus) => void (status = next);

const STOPPED: Record<StopReason, string> = {
  cancelled: "Loading was cancelled. What had loaded by then is included.",
  "timed-out": "Loading stopped after a minute, which is the longest it runs. What had loaded by then is included. Click Load the rest to go on.",
  failed: "Loading stopped because something went wrong. What had loaded by then is included. Click Load the rest to try again.",
};

export function setUpLoading(load: () => void, cancel: () => void): void {
  $("load-rest").addEventListener("click", load);
  const button = $<HTMLButtonElement>("load-cancel");
  button.addEventListener("click", () => {
    button.disabled = true;
    button.textContent = "Cancelling…";
    cancel();
  });
}

/** What is missing from the record or uncertain about it, and what can be done about that. */
export function renderNotice(record: RecordSnapshot, prefs: TablePreferences): void {
  const { activity, fields } = record;
  const warnings = [...recordWarnings(record, prefs), ...activity.warnings];
  const more = !!activity.unread || (!!activity.listing?.windowed && !activity.listing.reachedEnd) || fields.some((field) => field.unread);
  // While loading, the warnings would only count down what the progress already shows.
  $("notice").hidden = status.loading || (!warnings.length && !more);
  $("open-details-notice").hidden = !status.canOpenForm;
  $("warnings").replaceChildren(...warnings.map((warning) => element("li", warning)));
  renderLoading(record, more);
}

function renderLoading(record: RecordSnapshot, more: boolean): void {
  const { loading, stopped } = status;
  const loadButton = $("load-rest");
  const cancelButton = $<HTMLButtonElement>("load-cancel");
  const panel = $("loading");
  // Each button takes the other's place, so the keyboard focus goes with it.
  const wasFocused = document.activeElement === loadButton || document.activeElement === cancelButton;
  if (panel.hidden === loading) {
    cancelButton.disabled = false;
    cancelButton.textContent = "Cancel";
  }
  panel.hidden = !loading;
  loadButton.hidden = !more || loading;
  $("load-stopped").hidden = !stopped || loading || !more;
  $("load-stopped").textContent = stopped ? STOPPED[stopped] : "";
  if (wasFocused) (loading ? cancelButton : more ? loadButton : $("preview-toggle")).focus();
  if (!loading) return;

  const { fields, activity, percent } = loadProgress(record);
  // It still has to go through the activity to be sure there is no more.
  $("loading-title").textContent = percent === 100 ? "Checking for anything else…" : "Loading the rest of the record…";
  $("loading-percent").textContent = percent === null ? "" : `${percent}%`;
  const bar = $<HTMLProgressElement>("loading-bar");
  if (percent === null) bar.removeAttribute("value");
  else bar.value = percent;
  $("loading-fields").textContent = `Fields loaded: ${fields.loaded} / ${fields.total}`;
  $("loading-activity").hidden = !activity;
  if (activity) $("loading-activity").textContent = `Activity loaded: ${activity.loaded}${activity.total === null ? " so far" : ` / ${activity.total}`}`;
}

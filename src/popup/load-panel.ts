import { loadProgress } from "../shared/load-progress.ts";
import type { RecordSnapshot } from "../shared/types.ts";
import { $ } from "./dom.ts";

export interface LoadState {
  record: RecordSnapshot;
  loading: boolean;
  /** Why the last attempt ended early, if it did. */
  stopped: "cancelled" | "timed-out" | null;
  /** Whether the page has more to load. */
  more: boolean;
}

const STOPPED = {
  cancelled: "Loading was cancelled. What had loaded by then is included.",
  "timed-out": "Loading stopped after a minute, which is the longest it runs. What had loaded by then is included. Click Load the rest to go on.",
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

export function renderLoading({ record, loading, stopped, more }: LoadState): void {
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
  if (wasFocused) (loading ? cancelButton : more ? loadButton : $("preview")).focus();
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

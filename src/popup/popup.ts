import { loadChats, setUpChats } from "./components/chat-bar.ts";
import { closeReview } from "./components/chat-review.ts";
import { closeCollection, followInstance, refreshCollection, setUpCollection } from "./controllers/collection-controller.ts";
import { $ } from "./dom.ts";
import { changeOutput, copyExport, exportNow, loadOutputSettings, renderOutput, setUpExport, showExport } from "./controllers/export-controller.ts";
import { followLast, readLast } from "./session/last-export.ts";
import { setUpLoading, showPageStatus } from "./components/load-panel.ts";
import { onChangeElsewhere } from "../shared/storage.ts";
import { bestReport, readStructure, watchPage, type PageState, type PageWatch } from "./page-connection.ts";
import { followWindow, handOverToPanel, inPanel, setUpPanelButtons } from "./panel.ts";
import { clearRecord, renderRecord, setUpPreferences, turnOnRequired } from "./controllers/preferences-controller.ts";
import { setUpPresetActions } from "./controllers/preset-controller.ts";
import { catchTheRest, messageOf } from "./problems.ts";
import { type Current, readSettings, session } from "./session/record-session.ts";
import { hideValues, showRedactionSettings } from "./components/redaction-panel.ts";
import { setUpTheme } from "./components/theme.ts";
import { isCollecting, showPart } from "./view.ts";

/** Follows the tab, and shows its record or why there is none. The controllers do the rest. */

type OpenPage = Extract<PageState, { loadRest(): void }>;
/** The last look at a page that could be read. */
let page: OpenPage | null = null;
let watched: { tabId: number; page: PageWatch } | null = null;
let access = true;
/** What the button on the message does. */
let retry: (() => void) | null = null;

function showMessage(title: string, body = "", action: "describe" | "open-form" | (() => void) | null = null): void {
  showPart("message");
  $("message-title").textContent = title;
  $("message-body").textContent = body;
  $("structure").hidden = action !== "describe";
  $("open-details").hidden = action !== "open-form";
  retry = typeof action === "function" ? action : null;
  $("try-again").hidden = !retry;
}

async function onPageChange(state: PageState): Promise<void> {
  access = state.kind !== "no-access";
  if (!access) closeReview();
  if (state.kind === "no-access") {
    session.receive(null, { instance: "", documentId: "" });
    followInstance("");
    clearRecord();
    if (inPanel) showMessage("Click the extension's icon to read this tab", "Open a ServiceNow record, then click the icon in Chrome's toolbar. The extension can only read a tab after you do.");
    else showMessage("This page can't be read", "Open a ServiceNow record in this tab, then click the extension again.");
    return;
  }
  page = state;
  const best = bestReport(state.reports);
  showPageStatus({ loading: best?.loadingRest ?? false, stopped: best?.stoppedLoading ?? null, canOpenForm: !!state.openForm });
  const { isOtherRecord, isOtherTable } = session.receive(best?.snapshot ?? null, { instance: best?.instance ?? "", documentId: best?.documentId ?? "" });
  if ((isOtherRecord || !session.hasRecord) && !isCollecting()) closeReview();
  followInstance(best?.instance || (state.reports.find(({ instance }) => instance)?.instance ?? null));
  if (isOtherRecord) hideValues();
  if (!session.hasRecord) {
    clearRecord();
    if (state.reports.some(({ failed }) => failed)) {
      showMessage("This page could not be read", "Something on it was not as expected. Reload the page and open this again.", "describe");
      return;
    }
    if (state.openForm) {
      showMessage("The record's fields are on another tab", "This tab only shows a summary. Open the Details tab to read the whole record.", "open-form");
      return;
    }
    const hint = state.reports.find((report) => report.hint)?.hint;
    showMessage("No record found on this page", hint ?? "Open a single record, such as an incident. If it is still loading, it will appear here when it is ready.", "describe");
    return;
  }
  if (session.current) return renderRecord();

  // What is shown is still the last record's, so it must not be copied while the choices load.
  if (!isCollecting()) $<HTMLButtonElement>("copy").disabled = true;
  if (isOtherTable) showMessage("Reading the page…");
  let loaded: Current | null;
  try {
    loaded = await session.load(async (place) => {
      const [settings] = await Promise.all([readSettings(place), sharedReady, preferencesReady, lastReady]);
      return settings;
    });
  } catch (error) {
    // Going on with defaults could export what the user had set to be redacted, and then save them over the real ones.
    showMessage(messageOf(error), "The record is not shown, because it could be copied without your redaction settings.", reloadSettings);
    return;
  }
  if (!loaded) return;
  showRedactionSettings(loaded.redaction, loaded.policy);
  renderRecord(true);
}

/** Those that are the same for every record. */
function readSharedSettings(): Promise<unknown> {
  const ready = Promise.all([loadOutputSettings(), loadChats()]);
  ready.catch(() => {}); // Reported by whoever waits for it.
  return ready;
}

function reloadSettings(): void {
  sharedReady = readSharedSettings();
  closeReview(); // It may have to ask for more now.
  // Without them the collection cannot be shown, since it could then be used in ways that are not allowed.
  if (isCollecting()) sharedReady.then(refreshCollection).catch(closeCollection);
  if (!session.hasRecord || !page) return;
  session.reloadSettings();
  void onPageChange(page);
}

async function copyStructure(tabId: number): Promise<void> {
  const status = $("structure-status");
  try {
    await navigator.clipboard.writeText(await readStructure(tabId));
    status.textContent = "Copied to clipboard";
  } catch {
    status.textContent = "Copy failed. Reload the page and try again.";
  }
}

function watch(tabId: number): void {
  if (watched?.tabId === tabId) return;
  watched?.page.stop();
  session.leave(tabId);
  followInstance("");
  closeReview();
  clearRecord();
  access = true;
  showMessage("Reading the page…");
  $("structure-status").textContent = "";
  lastReady = readLast(tabId);
  watched = { tabId, page: watchPage(tabId, (state) => void onPageChange(state)) };
}

setUpTheme(); // First, before anything is drawn.
catchTheRest();
let lastReady: Promise<void> = Promise.resolve();
followLast(renderOutput);
const preferencesReady = setUpPreferences();
setUpExport();
setUpPresetActions();
setUpLoading(() => page?.loadRest(), () => page?.cancelLoad());
setUpCollection({
  ready: () => sharedReady,
  back() {
    if (session.current) renderRecord();
    else clearRecord();
  },
});
setUpChats({
  getReady: exportNow,
  turnOn: turnOnRequired,
  askFirst: (confirmChat) => changeOutput({ confirmChat }),
  showExport,
});
let sharedReady = readSharedSettings();
$("try-again").addEventListener("click", () => retry?.());
for (const id of ["open-details", "open-details-notice"]) $(id).addEventListener("click", () => page?.openForm?.());
$("copy-structure").addEventListener("click", () => watched && void copyStructure(watched.tabId));
document.addEventListener("keydown", async (event) => {
  if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.repeat || !(session.current || isCollecting())) return;
  if ((event.target as Element).closest("form")) return; // An unsaved name or prompt would be lost.
  event.preventDefault();
  if ((await copyExport()) && !inPanel) window.close();
});

async function start(): Promise<void> {
  document.documentElement.classList.toggle("panel", inPanel);
  const { id: windowId } = await chrome.windows.getCurrent();
  if (windowId === undefined) return showMessage("This page can't be read");
  if (!inPanel && (await handOverToPanel(windowId))) return window.close();
  setUpPanelButtons(windowId);
  if (inPanel) {
    followWindow(windowId, {
      show: watch,
      accessMayHaveChanged(tabId) {
        // A page being read is left alone, because starting over would forget what "Load the rest" found.
        if (watched?.tabId === tabId && (!access || watched.page.isWaiting())) watched.page.rescan();
      },
    });
    // Another window's panel may change the same settings. Saving over them from old copies would lose them.
    onChangeElsewhere(reloadSettings);
  }
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (tab?.id === undefined) showMessage("This page can't be read");
  else watch(tab.id);
}
// An organisation can change its policy at any time, and one that enforces redaction should not wait.
chrome.storage.managed.onChanged?.addListener(reloadSettings);
start().catch(() => showMessage("This page can't be read", "Something went wrong while opening.", () => location.reload()));

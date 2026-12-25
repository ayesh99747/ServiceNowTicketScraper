import { READING } from "../shared/limits.ts";
import { type CancelLoadRequest, PORT_NAME, type FrameReport, type LoadRestRequest, type StopReason } from "../shared/protocol.ts";
import type { RecordSnapshot } from "../shared/types.ts";
import { emptyPageHint, extractRecord, loadRest, unopenedFormTab } from "./adapters/registry.ts";
import { allShadowRoots, inOneScan } from "./dom.ts";
import { fillUnread, identityOf } from "./merge.ts";
import { describeStructure } from "./structure.ts";

/**
 * Injected into every frame each time the popup opens. Reports the record in this frame and keeps
 * reporting while the page changes, then goes quiet as soon as the popup closes.
 */

interface Handle {
  /** Called by the popup when the user asks for the page structure. */
  describe(): string;
  /** Switches to the tab holding the form. The only click this extension makes, and only on request. */
  openForm(): void;
  dispose(): void;
}
const shared = globalThis as typeof globalThis & { __recordToMarkdown?: Handle };

function serve(port: chrome.runtime.Port): () => void {
  let last = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pendingSince = 0;
  /** Held only while the popup is open, and gone with it. */
  let snapshot: RecordSnapshot | null = null;
  let loading: AbortController | null = null;
  let stopped: { reason: StopReason; record: string } | null = null;
  let isOpen = true;

  const report = (): FrameReport => {
    snapshot = fillUnread(extractRecord(document), snapshot);
    return {
      snapshot,
      failed: false,
      instance: location.hostname,
      visible: window.innerWidth > 0 && window.innerHeight > 0,
      hint: window === window.top ? emptyPageHint(document) : null,
      canOpenForm: (!snapshot || !!snapshot.partial) && !!unopenedFormTab(document),
      loadingRest: loading !== null,
      stoppedLoading: stopped && snapshot && identityOf(snapshot) === stopped.record ? stopped.reason : null,
    };
  };

  const send = () => {
    clearTimeout(timer);
    pendingSince = 0;
    let next: FrameReport;
    try {
      next = inOneScan(document, () => {
        observeNewRoots();
        return report();
      });
    } catch (error) {
      // Without this the popup would wait for ever, or keep showing what is no longer there.
      console.error("Record to Markdown could not read this page.", error);
      next = { snapshot: null, failed: true, instance: location.hostname, visible: innerWidth > 0 && innerHeight > 0, hint: null, canOpenForm: false, loadingRest: loading !== null, stoppedLoading: null };
    }
    const serialized = JSON.stringify(next);
    if (serialized === last) return;
    last = serialized;
    port.postMessage(next);
  };
  // Wait for the page to settle, but not forever: some pages never stop changing.
  const schedule = () => {
    if (loading) return; // It reports after each step itself.
    pendingSince ||= Date.now();
    clearTimeout(timer);
    timer = setTimeout(send, Math.max(0, Math.min(READING.settle, pendingSince + READING.longestWait - Date.now())));
  };

  const observer = new MutationObserver(schedule);
  const observed = new WeakSet<Node>();
  const observe = (root: Node) => {
    if (observed.has(root)) return;
    observed.add(root);
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class", "style", "value", "aria-busy", "aria-checked", "aria-selected"],
    });
  };
  // Changes inside a shadow root are not reported to observers outside it.
  const observeNewRoots = () => {
    observe(document);
    for (const root of allShadowRoots(document)) observe(root);
  };

  port.onMessage.addListener(async (message: LoadRestRequest | CancelLoadRequest) => {
    if (message.type === "cancel-load") return loading?.abort();
    if (message.type !== "load-rest" || loading) return;
    loading = new AbortController();
    const { signal } = loading;
    stopped = null;
    send();
    const startedOn = snapshot && identityOf(snapshot);
    try {
      const outcome = await loadRest(document, () => !signal.aborted && send(), signal);
      // The user may have moved on to another record, whose activity nobody has gone through.
      if (outcome === "end" && snapshot?.activity.listing && identityOf(snapshot) === startedOn) snapshot.activity.listing.reachedEnd = true;
      if (startedOn !== null && (outcome === "cancelled" || outcome === "timed-out")) stopped = { reason: outcome, record: startedOn };
    } catch (error) {
      console.error("Record to Markdown could not load the rest.", error);
      if (startedOn !== null) stopped = { reason: "failed", record: startedOn };
    } finally {
      loading = null;
      if (isOpen) send();
    }
  });
  document.addEventListener("input", schedule, true);
  document.addEventListener("change", schedule, true);
  window.addEventListener("resize", schedule);

  const stop = () => {
    isOpen = false;
    loading?.abort();
    clearTimeout(timer);
    observer.disconnect();
    document.removeEventListener("input", schedule, true);
    document.removeEventListener("change", schedule, true);
    window.removeEventListener("resize", schedule);
  };
  port.onDisconnect.addListener(stop);
  send();
  return stop;
}

function install(): Handle {
  const stops = new Set<() => void>();
  const onConnect = (port: chrome.runtime.Port) => {
    if (port.name !== PORT_NAME) return;
    const stop = serve(port);
    stops.add(stop);
    port.onDisconnect.addListener(() => stops.delete(stop));
  };
  chrome.runtime.onConnect.addListener(onConnect);
  return {
    describe: () => describeStructure(document),
    openForm: () => unopenedFormTab(document)?.click(),
    dispose() {
      for (const stop of stops) stop();
      chrome.runtime.onConnect.removeListener(onConnect);
    },
  };
}

// Replace any earlier copy so that a page never has two, including one left by an older version.
try {
  shared.__recordToMarkdown?.dispose();
} catch {
  // The earlier copy belonged to an extension context that no longer exists.
}
shared.__recordToMarkdown = install();

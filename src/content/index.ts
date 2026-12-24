import { PORT_NAME, type FrameReport } from "../shared/protocol.ts";
import { extractRecord, unsupportedInterface } from "./adapters/registry.ts";

/**
 * Injected into every frame each time the popup opens. Reports the record in this frame and keeps
 * reporting while the page changes, then goes quiet as soon as the popup closes.
 */

const SETTLE_MS = 200;
const MAX_WAIT_MS = 1000;

interface Handle {
  dispose(): void;
}
const shared = globalThis as typeof globalThis & { __recordToMarkdown?: Handle };

function report(): FrameReport {
  return {
    snapshot: extractRecord(document),
    visible: window.innerWidth > 0 && window.innerHeight > 0,
    unsupportedInterface: window === window.top ? unsupportedInterface(location) : null,
  };
}

function serve(port: chrome.runtime.Port): () => void {
  let last = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pendingSince = 0;

  const send = () => {
    timer = undefined;
    pendingSince = 0;
    const next = report();
    const serialized = JSON.stringify(next);
    if (serialized === last) return;
    last = serialized;
    port.postMessage(next);
  };
  // Wait for the page to settle, but not forever: some pages never stop changing.
  const schedule = () => {
    pendingSince ||= Date.now();
    clearTimeout(timer);
    timer = setTimeout(send, Math.max(0, Math.min(SETTLE_MS, pendingSince + MAX_WAIT_MS - Date.now())));
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["class", "style", "value", "aria-busy"],
  });
  document.addEventListener("input", schedule, true);
  document.addEventListener("change", schedule, true);
  window.addEventListener("resize", schedule);

  const stop = () => {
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

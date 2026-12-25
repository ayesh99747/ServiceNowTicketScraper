import { isChat } from "../shared/chats.ts";
import { READING } from "../shared/limits.ts";
import { type CancelLoadRequest, PORT_NAME, type FrameReport, type LoadRestRequest } from "../shared/protocol.ts";

/** The frame most likely to hold what the user is looking at. */
export function bestReport(reports: Iterable<FrameReport>): FrameReport | null {
  const score = ({ snapshot, visible }: FrameReport) => (snapshot ? 1 + snapshot.fields.length : 0) + (visible ? 10_000 : 0);
  return [...reports].filter((r) => r.snapshot).sort((a, b) => score(b) - score(a))[0] ?? null;
}

/**
 * The one frame whose tab may be switched: the one being shown, or else the only visible one that
 * offers it. Null when there is a choice, because switching the wrong one is worse than not helping.
 */
export function frameToSwitch(reports: ReadonlyMap<number, FrameReport>): number | null {
  const best = bestReport(reports.values());
  const candidates = [...reports].filter(([, report]) => report.canOpenForm && report.visible && (!best || report === best));
  return candidates.length === 1 ? candidates[0]![0] : null;
}

async function switchTab(tabId: number, frameId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      func: () => (globalThis as { __recordToMarkdown?: { openForm(): void } }).__recordToMarkdown?.openForm(),
    });
  } catch {
    // The frame has gone. The next scan reports what replaced it.
  }
}

export interface PageWatch {
  /** Looks again from the start, for when access to the page may have changed. */
  rescan(): void;
  /** Whether it is about to look again by itself, because no record was found or a frame has gone. */
  isWaiting(): boolean;
  stop(): void;
}

export type PageState =
  | { kind: "reports"; reports: FrameReport[]; loadRest: () => void; cancelLoad: () => void; openForm: (() => void) | null }
  | { kind: "no-access" };

/**
 * Injects the content script into every frame of the tab and streams what they find. Until a record
 * turns up it keeps looking, because the frame holding the form may load after the popup opens.
 */
export function watchPage(tabId: number, onChange: (state: PageState) => void): PageWatch {
  let ports: chrome.runtime.Port[] = [];
  let round = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const stopWaiting = () => {
    clearTimeout(retry);
    retry = undefined;
  };
  const disconnect = () => {
    stopWaiting();
    for (const port of ports) port.disconnect();
    ports = [];
  };

  const scan = async () => {
    const current = ++round;
    disconnect();

    let frames: chrome.scripting.InjectionResult[];
    try {
      // A pinned panel follows the user to a chat, where there is nothing for it to read.
      // A tab that has just opened only has the address it is heading for.
      const { url = "", pendingUrl = "" } = await chrome.tabs.get(tabId);
      if (isChat(url) || isChat(pendingUrl)) throw new Error("This is a chat");
      if (current !== round) return;
      frames = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: ["content.js"],
        injectImmediately: true,
      });
    } catch {
      if (current === round) onChange({ kind: "no-access" });
      return;
    }
    if (current !== round) return;

    const reports = new Map<number, FrameReport>();
    const byFrame = new Map<number, chrome.runtime.Port>();
    const rescanSoon = () => {
      clearTimeout(retry);
      retry = setTimeout(scan, READING.lookAgain);
    };
    const emit = () => {
      const best = bestReport(reports.values());
      const ask = (request: LoadRestRequest | CancelLoadRequest) => {
        const owner = [...reports].find(([, candidate]) => candidate === best)?.[0];
        if (owner !== undefined) byFrame.get(owner)?.postMessage(request);
      };
      const loadRest = () => ask({ type: "load-rest" });
      const cancelLoad = () => ask({ type: "cancel-load" });
      const target = frameToSwitch(reports);
      const openForm = target === null ? null : () => void switchTab(tabId, target);
      onChange({ kind: "reports", reports: [...reports.values()], loadRest, cancelLoad, openForm });
    };
    for (const { frameId, documentId } of frames) {
      const port = chrome.tabs.connect(tabId, { name: PORT_NAME, frameId });
      ports.push(port);
      byFrame.set(frameId, port);
      port.onMessage.addListener((report: FrameReport) => {
        if (current !== round) return;
        reports.set(frameId, { ...report, documentId });
        if (bestReport(reports.values())) stopWaiting();
        emit();
      });
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError; // The frame went away, which is expected.
        if (current !== round) return;
        const hadRecord = !!reports.get(frameId)?.snapshot;
        reports.delete(frameId);
        byFrame.delete(frameId);
        if (hadRecord) emit(); // Never leave a record on show, ready to copy, after its page has gone.
        rescanSoon();
      });
    }
    rescanSoon();
  };
  void scan();
  return {
    rescan: () => void scan(),
    isWaiting: () => retry !== undefined,
    stop() {
      round++;
      disconnect();
    },
  };
}

/** Describes how each frame of the page is built, without any of its content. */
export async function readStructure(tabId: number): Promise<string> {
  const results = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => (globalThis as { __recordToMarkdown?: { describe(): string } }).__recordToMarkdown?.describe() ?? "",
  });
  const { version } = chrome.runtime.getManifest();
  return [`Record to Markdown ${version}`, ...results.map(({ result }) => result).filter(Boolean)].join("\n\n");
}

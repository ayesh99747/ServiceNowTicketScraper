import { PORT_NAME, type FrameReport } from "../shared/protocol.ts";

const RETRY_MS = 1500;

/** The frame most likely to hold what the user is looking at. */
export function bestReport(reports: Iterable<FrameReport>): FrameReport | null {
  const score = ({ snapshot, visible }: FrameReport) => (snapshot ? 1 + snapshot.fields.length : 0) + (visible ? 10_000 : 0);
  return [...reports].filter((r) => r.snapshot).sort((a, b) => score(b) - score(a))[0] ?? null;
}

export type PageState =
  | { kind: "reports"; reports: FrameReport[] }
  | { kind: "no-access" };

/**
 * Injects the content script into every frame of the tab and streams what they find. Until a record
 * turns up it keeps looking, because the frame holding the form may load after the popup opens.
 */
export function watchPage(tabId: number, onChange: (state: PageState) => void): void {
  let ports: chrome.runtime.Port[] = [];
  let round = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const scan = async () => {
    const current = ++round;
    clearTimeout(retry);
    for (const port of ports) port.disconnect();
    ports = [];

    let frames: chrome.scripting.InjectionResult[];
    try {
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
    const rescanSoon = () => {
      clearTimeout(retry);
      retry = setTimeout(scan, RETRY_MS);
    };
    for (const { frameId } of frames) {
      const port = chrome.tabs.connect(tabId, { name: PORT_NAME, frameId });
      ports.push(port);
      port.onMessage.addListener((report: FrameReport) => {
        if (current !== round) return;
        reports.set(frameId, report);
        if (bestReport(reports.values())) clearTimeout(retry);
        onChange({ kind: "reports", reports: [...reports.values()] });
      });
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError; // The frame went away, which is expected.
        if (current !== round) return;
        reports.delete(frameId);
        rescanSoon();
      });
    }
    rescanSoon();
  };
  void scan();
}

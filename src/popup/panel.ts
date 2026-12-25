import type { PanelRequest } from "../shared/protocol.ts";
import { showProblem } from "./problems.ts";

/** Chrome closes a popup when the page is clicked. The same page in the side panel stays open. */
export const inPanel = location.pathname === "/panel.html";

/** Whether a panel pinned in this window has taken over, which makes the popup redundant. */
export async function handOverToPanel(windowId: number): Promise<boolean> {
  try {
    return (await chrome.runtime.sendMessage({ type: "show-in-panel", windowId } satisfies PanelRequest)) === true;
  } catch {
    return false; // No panel is open.
  }
}

export function setUpPanelButtons(windowId: number): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(".toggle-panel")) {
    button.textContent = inPanel ? "Unpin" : "Pin to side";
    button.title = inPanel ? "Closes this panel" : "Keeps this open beside the page while you work";
    button.addEventListener("click", async () => {
      // Chrome only opens the panel in direct response to the click, so nothing may be awaited first.
      try {
        if (!inPanel) await chrome.sidePanel.open({ windowId });
      } catch {
        return showProblem("panel", "The side panel could not be opened.");
      }
      window.close();
    });
  }
}

/** Keeps a panel on the tab its window is showing, and lets a click on the toolbar icon grant access. */
export function followWindow(windowId: number, actions: { show(tabId: number): void; accessMayHaveChanged(tabId: number): void }): void {
  chrome.tabs.onActivated.addListener((active) => {
    if (active.windowId === windowId) actions.show(active.tabId);
  });
  chrome.tabs.onUpdated.addListener((tabId, { status }) => {
    if (status === "complete") actions.accessMayHaveChanged(tabId);
  });
  chrome.runtime.onMessage.addListener((message: PanelRequest, _sender, respond) => {
    if (message.type !== "show-in-panel" || message.windowId !== windowId) return;
    respond(true);
    void chrome.tabs.query({ active: true, windowId }).then(([tab]) => {
      if (tab?.id !== undefined) actions.accessMayHaveChanged(tab.id);
    });
  });
}

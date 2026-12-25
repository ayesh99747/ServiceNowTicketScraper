import { forgetLast, type LastExport, lastExportKey, loadLast, saveLast } from "../shared/last-export.ts";
import { keepSaved } from "./problems.ts";
import { session } from "./record-session.ts";

/** Keeps what was last exported from the tab being shown, for the choice to export only what is new. */

let shownTab: number | null = null;

/** Never rejects: without it there is only the entire record to offer, which is always right. */
export async function readLast(tabId: number): Promise<void> {
  shownTab = tabId;
  const last = await loadLast(tabId).catch(() => null);
  if (shownTab === tabId) session.last = last;
}

/** For the user to start over, so that nothing counts as exported any more. */
export function forgetExports(): void {
  if (shownTab === null) return;
  const tabId = shownTab;
  session.last = null;
  session.scope = "all";
  keepSaved("last-export", () => forgetLast(tabId));
}

/** To be called once the text is where the user wanted it. Resolves when it is stored, since the popup may close right after. */
export async function rememberExport(next: LastExport | null): Promise<void> {
  if (!next || shownTab === null) return;
  const tabId = shownTab;
  session.exportedAs(next);
  let stored: Promise<void> | undefined;
  keepSaved("last-export", () => (stored = saveLast(tabId, next)));
  await stored?.catch(() => {});
}

/** A chat takes a while to get its text, and the background script stores this once it has. */
export function followLast(onChange: () => void): void {
  chrome.storage.session.onChanged.addListener((changes) => {
    const change = shownTab !== null && changes[lastExportKey(shownTab)];
    const last = change && (change.newValue as LastExport | undefined);
    if (!last || session.knows(last)) return;
    session.last = last;
    onChange();
  });
}

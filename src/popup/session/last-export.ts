import { forgetLast, type LastExport, lastExportKey, loadLast, saveLast } from "../../shared/export/last-export.ts";
import type { ChatId } from "../../shared/chats.ts";
import type { ExportSnapshot } from "./export-snapshot.ts";
import { keepSaved } from "../problems.ts";
import { session } from "./record-session.ts";

/** Keeps what was last exported from the tab being shown, for the choice to export only what is new. */

/** `session` must show the tab already. Never rejects: without it there is only the entire record to offer, which is always right. */
export async function readLast(tabId: number): Promise<void> {
  const last = await loadLast(tabId).catch(() => null);
  if (session.tabId === tabId) session.last = last;
}

/** For the user to start over, so that nothing counts as exported any more. */
export function forgetExports(): void {
  const { tabId } = session;
  if (tabId === null) return;
  session.last = null;
  session.scope = "all";
  keepSaved("last-export", () => forgetLast(tabId));
}

/** To be called once the text is where the user wanted it. Resolves when it is stored, since the popup may close right after. */
export async function rememberExport(taken: ExportSnapshot, to: ChatId | "clipboard"): Promise<LastExport | null> {
  const { tabId, scope } = taken;
  const last = taken.remember();
  if (!last || tabId === null) return null;
  const next = { ...last, to };
  // The user can have gone to another tab since, which has a history of its own.
  if (session.tabId === tabId) session.exportedAs(next, scope);
  let stored: Promise<void> | undefined;
  keepSaved("last-export", () => (stored = saveLast(tabId, next)));
  await stored?.catch(() => {});
  return next;
}

/** A chat takes a while to get its text, and the background script stores this once it has. */
export function followLast(onChange: () => void): void {
  chrome.storage.session.onChanged.addListener((changes) => {
    const { tabId } = session;
    const change = tabId !== null && changes[lastExportKey(tabId)];
    const last = change && (change.newValue as LastExport | undefined);
    if (!last || session.knows(last)) return;
    session.last = last;
    onChange();
  });
}

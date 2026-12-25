import type { Chat, ChatOutcome, ChatRequest } from "../shared/chats.ts";
import { CHAT } from "../shared/limits.ts";
import { EDITORS } from "./editors.ts";
import { showNote, type Target, useChatBox } from "./paste.ts";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

const NOTES: Partial<Record<ChatOutcome, string>> = {
  occupied: "there is already something in the chat box",
  moved: "this is not the new chat that was opened for it",
  refused: "the chat box did not take it",
  "timed-out": "the chat box could not be found",
};
const noteOn = (outcome: ChatOutcome, copied: boolean) =>
  NOTES[outcome] ? `The record was not pasted, because ${NOTES[outcome]}. ${copied ? "It is on your clipboard, so you can paste it yourself." : "Your organisation does not let it be put on the clipboard, so go back to the record to try again."}` : "";

/** Opens the chat and pastes the text once its box is there. Never rejects. */
export async function deliver(chat: Chat, { id, text, copied }: ChatRequest, signal: AbortSignal): Promise<ChatOutcome> {
  const tabId = await chrome.tabs.create({ url: chat.url }).then((tab) => tab.id, () => undefined);
  if (tabId === undefined) return "not-opened";
  const say = (message: string, cancelId: string | null = null) => chrome.scripting.executeScript({ target: { tabId }, func: showNote, args: [message, CHAT.noteStays, cancelId] }).catch(() => {});
  const outcome = await pasteWhenReady(tabId, { origins: chat.origins, ...EDITORS[chat.id] }, text, signal, () => say("Your record will be pasted here once the chat box is ready. Sign in if you need to.", id));
  await say(noteOn(outcome, copied));
  return outcome;
}

async function pasteWhenReady(tabId: number, target: Target, text: string, signal: AbortSignal, explain: () => Promise<unknown>): Promise<ChatOutcome> {
  const started = Date.now();
  /** When the box that is there now first refused. */
  let refusedSince: number | null = null;
  while (Date.now() - started < CHAT.giveUp) {
    await wait(CHAT.poll);
    if (signal.aborted) return "cancelled";
    try {
      await chrome.tabs.get(tabId);
    } catch {
      return "closed";
    }
    try {
      // Chrome refuses while the tab is on a site that is none of the chats, such as a sign-in page.
      const looks = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: useChatBox, args: [target, null] });
      if (looks.some(({ frameId, result }) => frameId === 0 && result === "elsewhere")) return "moved";
      const frame = looks.find(({ result }) => result === "ready");
      if (signal.aborted) return "cancelled";
      if (!frame) refusedSince = null;
      else {
        const [look] = await chrome.scripting.executeScript({ target: { tabId, documentIds: [frame.documentId] }, func: useChatBox, args: [target, text] });
        if (look?.result === "pasted" || look?.result === "occupied") return look.result;
        if (look?.result === "refused") {
          refusedSince ??= Date.now();
          if (Date.now() - refusedSince >= CHAT.refuses) return "refused";
        }
      }
    } catch {
      // Still loading, or somewhere else.
    }
    if (Date.now() - started > CHAT.explainAfter) await explain();
  }
  return "timed-out";
}

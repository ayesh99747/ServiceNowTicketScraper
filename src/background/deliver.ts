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
/** Those where pasting it by hand is not the answer. */
const OTHER_NOTES: Partial<Record<ChatOutcome, string>> = {
  unconfirmed: "The record was pasted, but the chat box does not hold exactly what was exported. Check it before you send it.",
  disallowed: "The record was not pasted, because your organisation's rules no longer allow it.",
};
const noteOn = (outcome: ChatOutcome, copied: boolean) =>
  OTHER_NOTES[outcome] ?? (NOTES[outcome] ? `The record was not pasted, because ${NOTES[outcome]}. ${copied ? "It should be on your clipboard, so you can paste it yourself. If it is not, go back to the record and copy it." : "Your organisation does not let it be put on the clipboard, so go back to the record to try again."}` : "");

/**
 * Opens the chat and pastes the text once its box is there. Never rejects. `isAllowed` is asked right
 * before pasting, since signing in can take minutes and the organisation's rules can change meanwhile.
 */
export async function deliver(chat: Chat, { id, text, copied }: ChatRequest, signal: AbortSignal, isAllowed: () => Promise<boolean>): Promise<ChatOutcome> {
  const tabId = await chrome.tabs.create({ url: chat.url }).then((tab) => tab.id, () => undefined);
  if (tabId === undefined) return "not-opened";
  const say = (message: string, cancelId: string | null = null) => chrome.scripting.executeScript({ target: { tabId }, func: showNote, args: [message, CHAT.noteStays, cancelId] }).catch(() => {});
  const outcome = await pasteWhenReady(tabId, { origins: chat.origins, ...EDITORS[chat.id] }, text, { signal, isAllowed, explain: () => say("Your record will be pasted here once the chat box is ready. Sign in if you need to.", id) });
  await say(noteOn(outcome, copied));
  return outcome;
}

async function pasteWhenReady(tabId: number, target: Target, text: string, { signal, isAllowed, explain }: { signal: AbortSignal; isAllowed(): Promise<boolean>; explain(): Promise<unknown> }): Promise<ChatOutcome> {
  const stopped = (): ChatOutcome => (signal.reason === "disallowed" ? "disallowed" : "cancelled");
  const started = Date.now();
  /** When the box that is there now first refused. */
  let refusedSince: number | null = null;
  /** Until then, whatever is in the box is the user's own. */
  let hasTried = false;
  /** The page that was last told what is going on, and when. */
  let explainedTo: string | undefined;
  let explainedAt = 0;
  while (Date.now() - started < CHAT.giveUp) {
    await wait(CHAT.poll);
    if (signal.aborted) return stopped();
    try {
      await chrome.tabs.get(tabId);
    } catch {
      return "closed";
    }
    try {
      // Chrome refuses while the tab is on a site that is none of the chats, such as a sign-in page.
      const looks = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: useChatBox, args: [target, null, hasTried] });
      if (looks.some(({ frameId, result }) => frameId === 0 && result === "elsewhere")) return "moved";
      const frame = looks.find(({ result }) => result === "ready");
      if (signal.aborted) return stopped();
      if (!frame) refusedSince = null;
      else {
        if (!(await isAllowed())) return "disallowed";
        if (signal.aborted) return stopped();
        const [look] = await chrome.scripting.executeScript({ target: { tabId, documentIds: [frame.documentId] }, func: useChatBox, args: [target, text, hasTried] });
        hasTried = true;
        if (look?.result === "pasted" || look?.result === "unconfirmed" || look?.result === "occupied") return look.result;
        if (look?.result === "refused") {
          refusedSince ??= Date.now();
          if (Date.now() - refusedSince >= CHAT.refuses) return "refused";
        }
      }
      const documentId = looks.find(({ frameId }) => frameId === 0)?.documentId;
      const isDue = documentId !== explainedTo || Date.now() - explainedAt >= CHAT.explainAgain;
      if (isDue && Date.now() - started > CHAT.explainAfter) {
        await explain();
        explainedTo = documentId;
        explainedAt = Date.now();
      }
    } catch {
      // Still loading, or somewhere else, where a note cannot be shown either.
    }
  }
  return "timed-out";
}

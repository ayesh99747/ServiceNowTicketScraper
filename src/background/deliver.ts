import type { Chat } from "../shared/chats.ts";
import { CHAT } from "../shared/limits.ts";
import { EDITORS } from "./editors.ts";
import { showNote, useChatBox } from "./paste.ts";

/** How it ended. Only `not-opened` leaves the user where they were, without a tab that explains itself. */
export type Outcome = "pasted" | "closed" | "timed-out" | "not-opened";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Opens the chat and pastes the text once its box is there. Never rejects. */
export async function deliver(chat: Chat, text: string): Promise<Outcome> {
  const tabId = await chrome.tabs.create({ url: chat.url }).then(({ id }) => id, () => undefined);
  if (tabId === undefined) return "not-opened";
  const boxes = EDITORS[chat.id];
  const started = Date.now();
  const say = (message: string) => chrome.scripting.executeScript({ target: { tabId }, func: showNote, args: [message, CHAT.noteStays] }).catch(() => {});
  let explained = false;

  while (Date.now() - started < CHAT.giveUp) {
    await wait(CHAT.poll);
    try {
      await chrome.tabs.get(tabId);
    } catch {
      return "closed";
    }
    try {
      // Chrome refuses while the tab is on any other site, such as a sign-in page, so the text can only go to the chat.
      const frames = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: useChatBox, args: [boxes, null] });
      const frame = frames.find(({ result }) => result === "ready");
      if (frame) {
        const [outcome] = await chrome.scripting.executeScript({ target: { tabId, documentIds: [frame.documentId] }, func: useChatBox, args: [boxes, text] });
        if (outcome?.result === "pasted") return "pasted";
      }
    } catch {
      // Still loading, or somewhere else.
    }
    if (!explained && Date.now() - started > CHAT.explainAfter) {
      explained = true;
      await say("Your record will be pasted here once the chat box is ready. Sign in if you need to.");
    }
  }
  await say("The record could not be pasted automatically. It is on your clipboard, so you can paste it yourself.");
  return "timed-out";
}

import { type Chat, CHATS, type OpenChatRequest, PENDING_KEY, type PendingChat } from "../shared/chats.ts";
import { showNote, useChatBox } from "./paste.ts";

/** Runs only while a record is on its way to a chat. Everything else happens in the popup and the page. */

const LOOK_MS = 400;
/** Long enough to sign in. */
const GIVE_UP_MS = 3 * 60_000;
const EXPLAIN_MS = 12_000;
/** How long the user has to answer when Chrome asks for access. */
const PENDING_MS = 5 * 60_000;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function paste(chat: Chat, text: string): Promise<void> {
  const { id: tabId } = await chrome.tabs.create({ url: chat.url });
  if (tabId === undefined) return;
  const started = Date.now();
  const say = (message: string) => chrome.scripting.executeScript({ target: { tabId }, func: showNote, args: [message] }).catch(() => {});
  let explained = false;

  while (Date.now() - started < GIVE_UP_MS) {
    await wait(LOOK_MS);
    try {
      await chrome.tabs.get(tabId);
    } catch {
      return; // The user closed it.
    }
    try {
      // Chrome refuses while the tab is on any other site, such as a sign-in page, so the text can only go to the chat.
      const frames = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: useChatBox, args: [chat.boxes, null] });
      const frame = frames.find(({ result }) => result === "ready");
      if (frame) {
        const [outcome] = await chrome.scripting.executeScript({ target: { tabId, documentIds: [frame.documentId] }, func: useChatBox, args: [chat.boxes, text] });
        if (outcome?.result === "pasted") return;
      }
    } catch {
      // Still loading, or somewhere else.
    }
    if (!explained && Date.now() - started > EXPLAIN_MS) {
      explained = true;
      await say("Your record will be pasted here once the chat box is ready. Sign in if you need to.");
    }
  }
  await say("The record could not be pasted automatically. It is on your clipboard, so you can paste it yourself.");
}

let turn: Promise<unknown> = Promise.resolve();
/** One at a time, so that a record can never be taken twice. */
function openPending(): Promise<unknown> {
  turn = turn.then(async () => {
    const pending = (await chrome.storage.session.get(PENDING_KEY))[PENDING_KEY] as PendingChat | undefined;
    const chat = CHATS.find(({ id }) => id === pending?.chatId);
    if (!pending || !chat) return;
    const isLate = Date.now() - pending.at > PENDING_MS;
    if (!isLate && !(await chrome.permissions.contains({ origins: chat.origins }))) return; // Waits for `onAdded`.
    await chrome.storage.session.remove(PENDING_KEY);
    if (!isLate) void paste(chat, pending.text);
  }).catch((error) => console.error(error));
  return turn;
}

chrome.runtime.onMessage.addListener((message: OpenChatRequest) => {
  if (message.type !== "open-chat") return;
  const pending: PendingChat = { chatId: message.chatId, text: message.text, at: Date.now() };
  void chrome.storage.session.set({ [PENDING_KEY]: pending }).then(openPending);
});
chrome.permissions.onAdded.addListener(() => void openPending());

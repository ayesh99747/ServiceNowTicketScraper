import { type CancelChatMessage, type Chat, type ChatFailedMessage, CHATS, type OpenChatMessage } from "../shared/chats.ts";
import { $ } from "./dom.ts";
import { setStatus } from "./problems.ts";

/** The last request from here, to know whether a failure is about it. */
let last: { id: string; fail: () => void } | null = null;

/** Whether the background script did what was asked. */
const ask = (message: OpenChatMessage | CancelChatMessage): Promise<boolean> => chrome.runtime.sendMessage(message).then((answer) => answer === true, () => false);

/** `getText` returns what to paste, or null if there is nothing ready. */
export function setUpChats(getText: () => string | null): void {
  // Left over if Chrome's question went unanswered and closed the popup.
  void ask({ type: "cancel-chat" });
  chrome.runtime.onMessage.addListener((message: ChatFailedMessage) => {
    if (message.type === "chat-failed" && message.id === last?.id) last.fail();
  });
  $("chats").append(...CHATS.map((chat) => chatButton(chat, () => void open(chat, getText()))));
}

function chatButton({ id, name }: Chat, onClick: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.chat = id;
  button.title = `Opens ${name} in a new tab and pastes this. You review it and send it yourself.`;
  const logo = document.createElement("img");
  logo.src = `logos/${id}.svg`;
  logo.alt = "";
  button.append(logo, name);
  button.addEventListener("click", onClick);
  return button;
}

async function open({ id: chatId, name, origins }: Chat, text: string | null): Promise<void> {
  if (text === null) return;
  const id = crypto.randomUUID();
  // Access comes with the extension, so Chrome asks only if the user has limited it since.
  // All three start at once: it can only ask in direct response to a click, and the popup may close at any moment.
  const copied = navigator.clipboard.writeText(text).then(() => true, () => false);
  const fail = async (reason: string) => setStatus(`Not opened: ${reason}.${(await copied) ? " Copied to clipboard instead." : ""}`, true);
  last = { id, fail: () => void fail(`${name} could not be opened`) };
  const accepted = ask({ type: "open-chat", request: { id, chatId, text } });
  const allowed = await chrome.permissions.request({ origins }).catch(() => false);
  if (!(await accepted)) return fail(`${name} could not be opened`);
  if (allowed) return;
  await ask({ type: "cancel-chat", id });
  await fail(`${name} needs your permission`);
}

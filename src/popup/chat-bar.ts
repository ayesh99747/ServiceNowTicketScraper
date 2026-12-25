import { type Chat, CHATS, type OpenChatRequest, PENDING_KEY } from "../shared/chats.ts";
import { $ } from "./dom.ts";

/** `getText` returns what to paste, or null if there is nothing ready. */
export function setUpChats(getText: () => string | null, say: (message: string) => void): void {
  // Left over if Chrome's question went unanswered and closed the popup.
  void chrome.storage.session.remove(PENDING_KEY);
  $("chats").append(...CHATS.map((chat) => chatButton(chat, () => void open(chat, getText(), say))));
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

async function open({ id, name, origins }: Chat, text: string | null, say: (message: string) => void): Promise<void> {
  if (text === null) return;
  // Access comes with the extension, so Chrome asks only if the user has limited it since.
  // All three start at once: it can only ask in direct response to a click, and the popup may close at any moment.
  const copied = navigator.clipboard.writeText(text).then(() => true, () => false);
  const sent = chrome.runtime.sendMessage({ type: "open-chat", chatId: id, text } satisfies OpenChatRequest).catch(() => {});
  const allowed = await chrome.permissions.request({ origins }).catch(() => false);
  if (allowed) return;
  await sent;
  await chrome.storage.session.remove(PENDING_KEY);
  say(`Not opened: ${name} needs your permission.${(await copied) ? " Copied to clipboard instead." : ""}`);
}

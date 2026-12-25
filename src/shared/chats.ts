/** A chat site the record can be pasted into. Its origins must also be listed in the manifest. */
export interface Chat {
  id: string;
  name: string;
  url: string;
  /** Every address the chat box may end up at, since these sites redirect. */
  origins: string[];
  /** Where the chat box is, best first. If none is there, the largest text box is used. */
  boxes: string[];
}

export const CHATS: readonly Chat[] = [
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/", origins: ["https://chatgpt.com/*"], boxes: ["#prompt-textarea[contenteditable='true']", "textarea[name='prompt']"] },
  { id: "claude", name: "Claude", url: "https://claude.ai/new", origins: ["https://claude.ai/*"], boxes: ["[data-testid='chat-input'][contenteditable='true']", ".ProseMirror[contenteditable='true']"] },
  { id: "gemini", name: "Gemini", url: "https://gemini.google.com/app", origins: ["https://gemini.google.com/*"], boxes: [".ql-editor[contenteditable='true']"] },
  {
    id: "copilot",
    name: "Microsoft Copilot",
    // Serves work and personal accounts. copilot.microsoft.com now leads to a page without a chat box.
    url: "https://m365.cloud.microsoft/chat",
    origins: ["https://m365.cloud.microsoft/*", "https://copilot.cloud.microsoft/*", "https://copilot.microsoft.com/*"],
    boxes: ["#m365-chat-editor-target-element", "#userInput"],
  },
];

/** Whether an address is one of the chats. The extension pastes there, and must not read them. */
export const isChat = (url: string) => {
  const host = URL.parse(url)?.hostname;
  return CHATS.some(({ origins }) => origins.some((origin) => new URL(origin.slice(0, -1)).hostname === host));
};

/**
 * Held in session storage, which Chrome keeps in memory only, because the background script can be
 * stopped while Chrome asks the user for access. Removed as soon as it is used.
 */
export const PENDING_KEY = "pendingChat";
export interface PendingChat {
  chatId: string;
  text: string;
  at: number;
}

/** Sent by the popup, which closes when a new tab opens and so cannot do the pasting itself. */
export interface OpenChatRequest {
  type: "open-chat";
  chatId: string;
  text: string;
}

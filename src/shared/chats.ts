export type ChatId = "chatgpt" | "claude" | "gemini" | "copilot";

/** A chat site the record can be pasted into. Its origins must also be listed in the manifest. */
export interface Chat {
  id: ChatId;
  name: string;
  url: string;
  /** Every address the chat box may end up at, since these sites redirect. */
  origins: string[];
}

export const CHATS: readonly Chat[] = [
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/", origins: ["https://chatgpt.com/*"] },
  { id: "claude", name: "Claude", url: "https://claude.ai/new", origins: ["https://claude.ai/*"] },
  { id: "gemini", name: "Gemini", url: "https://gemini.google.com/app", origins: ["https://gemini.google.com/*"] },
  {
    id: "copilot",
    name: "Microsoft Copilot",
    // Serves work and personal accounts. copilot.microsoft.com now leads to a page without a chat box.
    url: "https://m365.cloud.microsoft/chat",
    origins: ["https://m365.cloud.microsoft/*", "https://copilot.cloud.microsoft/*", "https://copilot.microsoft.com/*"],
  },
];

/** Whether an address is one of the chats. The extension pastes there, and must not read them. */
export const isChat = (url: string) => {
  const host = URL.parse(url)?.hostname;
  return CHATS.some(({ origins }) => origins.some((origin) => new URL(origin.slice(0, -1)).hostname === host));
};

export interface ChatRequest {
  id: string;
  chatId: ChatId;
  text: string;
}
/** Sent by the popup, which closes when a new tab opens and so cannot do the pasting itself. Answered with whether it was accepted. */
export interface OpenChatMessage {
  type: "open-chat";
  request: ChatRequest;
}
/** Sent by the popup when the user refuses access. Without an id it is about any request still waiting. */
export interface CancelChatMessage {
  type: "cancel-chat";
  id?: string;
}
/** Sent by the background script when an accepted request came to nothing. */
export interface ChatFailedMessage {
  type: "chat-failed";
  id: string;
}

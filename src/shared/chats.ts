import type { PasteFacts } from "./policy/ai-policy.ts";
import type { LastExport } from "./export/last-export.ts";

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
export const isChat = (url: string): boolean => {
  // Not `URL.parse`, which needs Chrome 126.
  if (!URL.canParse(url)) return false;
  const { hostname } = new URL(url);
  return CHATS.some(({ origins }) => origins.some((origin) => new URL(origin.slice(0, -1)).hostname === hostname));
};

/**
 * How a request ended. `cancelled` includes being replaced by a newer one. `disallowed` is by the
 * organisation. `unconfirmed` means that something was pasted, but the box does not hold all of it as it was.
 */
export type ChatOutcome = "pasted" | "unconfirmed" | "disallowed" | "occupied" | "moved" | "closed" | "timed-out" | "refused" | "not-opened" | "cancelled" | "expired";

export interface ChatRequest {
  id: string;
  chatId: ChatId;
  /** The tab the record is from. */
  tabId: number;
  text: string;
  /** Whether the text was put on the clipboard too, which the organisation can rule out. Sent before it is known to have worked. */
  copied: boolean;
  facts: PasteFacts;
  /** The organisation's rules for redaction that the text was written under. */
  rules: string;
  /** Becomes the tab's last export once the text was pasted, and not if it never was. Null for a collection. */
  last: LastExport | null;
}
/** Sent by the popup, which closes when a new tab opens and so cannot do the pasting itself. Answered with whether it was accepted. */
export interface OpenChatMessage {
  type: "open-chat";
  request: ChatRequest;
}
/** Sent by the popup when the user refuses access, and by the note on the chat's page. */
export interface CancelChatMessage {
  type: "cancel-chat";
  id: string;
}
/** Sent by the background script when an accepted request has ended, however it did. */
export interface ChatEndedMessage {
  type: "chat-ended";
  id: string;
  outcome: ChatOutcome;
}

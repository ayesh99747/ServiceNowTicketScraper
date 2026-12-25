import type { ChatId } from "../shared/chats.ts";

export interface Editor {
  /** Selectors for the chat box. */
  boxes: string[];
  /** Starts of addresses that show a conversation the user already has, and not the new one that was opened. */
  conversations: string[];
}

/**
 * Where each site keeps its chat box. This is what breaks when a site changes, and then nothing is
 * pasted: any other box on the page could be a feedback form or someone's draft.
 */
export const EDITORS: Record<ChatId, Editor> = {
  chatgpt: { boxes: ["#prompt-textarea[contenteditable='true']", "textarea[name='prompt']"], conversations: ["/c/", "/g/", "/share/"] },
  claude: { boxes: ["[data-testid='chat-input'][contenteditable='true']", ".ProseMirror[contenteditable='true']"], conversations: ["/chat/", "/project/", "/share/"] },
  gemini: { boxes: [".ql-editor[contenteditable='true']"], conversations: ["/app/", "/gem/", "/share/"] },
  copilot: { boxes: ["#m365-chat-editor-target-element", "#userInput"], conversations: ["/chat/conversation/"] },
};

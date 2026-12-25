import type { ChatId } from "../shared/chats.ts";

/**
 * Where each site keeps its chat box, as selectors with the best first. This is what breaks when a site
 * changes. If none of them matches, the largest text box on the page is used.
 */
export const EDITORS: Record<ChatId, string[]> = {
  chatgpt: ["#prompt-textarea[contenteditable='true']", "textarea[name='prompt']"],
  claude: ["[data-testid='chat-input'][contenteditable='true']", ".ProseMirror[contenteditable='true']"],
  gemini: [".ql-editor[contenteditable='true']"],
  copilot: ["#m365-chat-editor-target-element", "#userInput"],
};

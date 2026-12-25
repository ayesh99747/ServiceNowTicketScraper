import type { CancelChatMessage, OpenChatMessage } from "../shared/chats.ts";
import { accept, accessGiven, cancel, policyChanged, tabClosed, timeIsUp } from "./requests.ts";

/** Runs while a record is on its way to a chat, and to tidy up when a tab closes. Everything else happens in the popup and the page. */

chrome.runtime.onMessage.addListener((message: OpenChatMessage | CancelChatMessage, _sender, respond) => {
  const work = message.type === "open-chat" ? accept(message.request) : message.type === "cancel-chat" ? cancel(message.id) : null;
  if (!work) return;
  work.then(() => respond(true), (error) => {
    console.error(error);
    respond(false);
  });
  return true; // The answer comes later.
});
chrome.permissions.onAdded.addListener(() => {
  accessGiven().catch((error) => console.error(error));
});
chrome.storage.managed.onChanged?.addListener(() => {
  policyChanged().catch((error) => console.error(error));
});
chrome.alarms.onAlarm.addListener(({ name }) => {
  timeIsUp(name).catch((error) => console.error(error));
});
chrome.tabs.onRemoved.addListener((tabId) => {
  tabClosed(tabId).catch((error) => console.error(error));
});

import { type AiPolicy, isClear, loadAiPolicy, obstacles } from "../../shared/policy/ai-policy.ts";
import { type CancelChatMessage, type Chat, type ChatEndedMessage, type ChatOutcome, CHATS, type OpenChatMessage } from "../../shared/chats.ts";
import { askForReview, setUpReview } from "./chat-review.ts";
import { $ } from "../dom.ts";
import type { ExportSnapshot } from "../session/export-snapshot.ts";
import { setStatus, showProblem } from "../problems.ts";

/** What went wrong, for the outcomes that are neither a success nor the user's own doing. */
const FAILURES: Partial<Record<ChatOutcome, (name: string) => string>> = {
  occupied: (name) => `Not pasted into ${name}, because there was already something in the chat box.`,
  moved: (name) => `Not pasted into ${name}, because the tab moved on to something else.`,
  "timed-out": (name) => `Not pasted into ${name}, because its chat box could not be found.`,
  refused: (name) => `Not pasted into ${name}, because its chat box did not take it.`,
  unconfirmed: (name) => `Pasted into ${name}, but its chat box does not hold exactly what was exported. Check it before you send it.`,
  disallowed: (name) => `Not pasted into ${name}, because your organisation's rules no longer allow it.`,
  expired: (name) => `Not opened: ${name} needs your permission.`,
};

let policy: AiPolicy | null = null;
let showExport = () => {};
/** The user wants to be asked, whatever the organisation requires. */
let asksFirst = false;
/** Of the export on show. Not all of it, so that nothing of a record stays here once it has gone. */
let facts: ExportSnapshot["facts"] | null = null;

/** Those from here that have not ended, to know which news is about them. */
const requests = new Map<string, { name: string; fail: (reason: string) => void }>();

/** Whether the background script did what was asked. */
const ask = (message: OpenChatMessage | CancelChatMessage): Promise<boolean> => chrome.runtime.sendMessage(message).then((answer) => answer === true, () => false);

export interface ChatActions {
  /** What to paste, or null if there is nothing ready. Shows it too. */
  getReady(): ExportSnapshot | null;
  /** Turns on what the organisation requires. */
  turnOn(required: { redaction: boolean; privacy: boolean }): void;
  /** Whether to ask before every chat from now on. */
  askFirst(on: boolean): void;
  /** Takes the user to the preview. */
  showExport(): void;
}

export function setUpChats({ getReady, turnOn, askFirst, showExport: show }: ChatActions): void {
  showExport = show;
  setUpReview();
  $<HTMLInputElement>("chats-confirm").addEventListener("change", (event) => askFirst((event.target as HTMLInputElement).checked));
  chrome.runtime.onMessage.addListener(({ type, id, outcome }: ChatEndedMessage) => {
    const request = type === "chat-ended" && requests.get(id);
    if (!request) return;
    requests.delete(id);
    if (outcome === "not-opened") return request.fail(`${request.name} could not be opened`);
    // The chat is in front by now, so this is on top of whatever the panel shows.
    const failure = FAILURES[outcome]?.(request.name);
    if (failure) showProblem(`chat:${request.name}`, failure);
  });
  $("chats-label").after(...CHATS.map((chat) => chatButton(chat, () => choose(chat, getReady()))));
  $("chats-turn-on").addEventListener("click", () => {
    if (policy && facts) turnOn(obstacles(policy, { ...facts, reviewed: false }));
    $("chats").querySelector<HTMLElement>("[data-chat]:not([hidden])")?.focus(); // The button is gone.
  });
}

/** Rejects if the organisation's policy could not be read. */
export async function loadChats(): Promise<void> {
  policy = await loadAiPolicy();
}

/** Offers the chats the organisation allows for this export, or says what it requires first. Null when nothing is selected. */
export function renderChats(taken: ExportSnapshot | null, askFirst: boolean): void {
  facts = taken?.facts ?? null;
  asksFirst = askFirst;
  if (!policy) return;
  const { chats } = policy;
  const { table, redaction, privacy } = facts ? obstacles(policy, { ...facts, reviewed: true }) : { table: false, redaction: false, privacy: false };
  const isCollection = taken?.recordId === null;
  $("chats").hidden = !chats.length || !taken;
  $("chats-label").hidden = table;
  for (const button of $("chats").querySelectorAll<HTMLButtonElement>("[data-chat]")) {
    button.hidden = table || !chats.some(({ id }) => id === button.dataset.chat);
    button.disabled = redaction || privacy;
  }
  const required = new Intl.ListFormat("en").format([...(redaction ? ["redaction of everything it looks for"] : []), ...(privacy ? ["Privacy mode"] : [])]);
  const [ofTable, here] = isCollection
    ? ["some of these records", "in every record. Turn it on where it is off, then update that record in the collection"]
    : ["records of this table", "here"];
  const reason = table ? `Your organisation does not allow ${ofTable} to be opened in an AI chat.` : required ? `Your organisation requires ${required} ${here}.` : "";
  $("chats-reason").hidden = !reason;
  if ($("chats-reason-text").textContent !== reason) $("chats-reason-text").textContent = reason;
  $("chats-turn-on").hidden = table || isCollection;
  const confirm = $<HTMLInputElement>("chats-confirm");
  // What the user chose is kept for when it is no longer required.
  confirm.checked = policy.confirmBeforePaste || askFirst;
  confirm.disabled = policy.confirmBeforePaste;
  $("chats-confirm-row").hidden = table;
  $("chats-confirm-row").title = policy.confirmBeforePaste ? "Required by your organisation" : "Shows what the export holds, and asks, before it opens a chat";
}

/** Whether any chat may ever take an export, once what the organisation requires is turned on. */
export const canOpen = (of: ExportSnapshot["facts"]) => !!policy?.chats.length && !obstacles(policy, { ...of, reviewed: true }).table;

function choose(chat: Chat, taken: ExportSnapshot | null): void {
  if (!taken || !policy) return;
  const { summary, workNotes, warning } = taken;
  const { review, ...rest } = obstacles(policy, { ...taken.facts, reviewed: false });
  if (!isClear({ ...rest, review: false })) return; // Checked again, because bringing it up to date may have changed it.
  const go = (reviewed: boolean) => void open(chat, taken, reviewed, taken.mayCopy && policy!.clipboard);
  if (!review && !asksFirst && !warning) return go(false);
  // Pastes the text as it was reviewed, even if more of the record loads meanwhile.
  const shown = warning ? { ...summary, checks: [{ text: warning, isFine: false }, ...summary.checks] } : summary;
  askForReview({ chat: chat.name, summary: shown, workNotes: policy.reviewWorkNotes ? workNotes : [], onAgree: () => go(true), onRead: showExport });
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

async function open({ id: chatId, name, origins }: Chat, taken: ExportSnapshot, reviewed: boolean, mayCopy: boolean): Promise<void> {
  const { text, tabId, rules } = taken;
  if (tabId === null) return;
  const id = crypto.randomUUID();
  // Access comes with the extension, so Chrome asks only if the user has limited it since.
  // All three start at once: it can only ask in direct response to a click, and the popup may close at any moment.
  const copied = mayCopy ? navigator.clipboard.writeText(text).then(() => true, () => false) : Promise.resolve(false);
  const fail = async (reason: string) => {
    requests.delete(id);
    setStatus(`Not opened: ${reason}.${(await copied) ? " Copied to clipboard instead." : ""}`, true);
  };
  requests.set(id, { name, fail: (reason) => void fail(reason) });
  const accepted = ask({ type: "open-chat", request: { id, chatId, tabId, text, rules, last: taken.remember(), copied: mayCopy, facts: { ...taken.facts, reviewed } } });
  const allowed = await chrome.permissions.request({ origins }).catch(() => false);
  if (!(await accepted)) return fail(`${name} could not be opened`);
  if (allowed) return;
  await ask({ type: "cancel-chat", id });
  await fail(`${name} needs your permission`);
}

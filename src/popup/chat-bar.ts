import { type AiPolicy, isClear, loadAiPolicy, obstacles, type PasteFacts } from "../shared/ai-policy.ts";
import { type CancelChatMessage, type Chat, type ChatEndedMessage, type ChatOutcome, CHATS, type OpenChatMessage } from "../shared/chats.ts";
import type { LastExport } from "../shared/last-export.ts";
import type { ActivityEntry } from "../shared/types.ts";
import { askForReview, setUpReview } from "./chat-review.ts";
import { $ } from "./dom.ts";
import type { ExportSummary } from "./export-summary.ts";
import { setStatus, showProblem } from "./problems.ts";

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

/** An export as it stands, by what matters to a chat. */
export interface ChatExport {
  facts: Omit<PasteFacts, "reviewed">;
  /** Whether this may be copied at all. */
  mayCopy: boolean;
  /** The user wants to be asked, whatever the organisation requires. */
  askFirst: boolean;
  /** Something about a chat that the user has to know first, so they are asked whatever they chose. */
  warning: string | null;
  summary: ExportSummary;
  workNotes: ActivityEntry[];
  /** Set when it is of several records. */
  collection?: { isEmpty: boolean };
}
interface Ready {
  text: string;
  /** To be remembered once it was pasted. */
  last: LastExport | null;
  tabId: number;
}

let policy: AiPolicy | null = null;
let showExport = () => {};
let latest: ChatExport | null = null;

/** Those from here that have not ended, to know which news is about them. */
const requests = new Map<string, { name: string; fail: (reason: string) => void }>();

/** Whether the background script did what was asked. */
const ask = (message: OpenChatMessage | CancelChatMessage): Promise<boolean> => chrome.runtime.sendMessage(message).then((answer) => answer === true, () => false);

export interface ChatActions {
  /** What to paste and the tab it is from, or null if there is nothing ready. Brings the summary up to date. */
  getReady(): Ready | null;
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
    if (policy && latest) turnOn(obstacles(policy, { ...latest.facts, reviewed: false }));
    $("chats").querySelector<HTMLElement>("[data-chat]:not([hidden])")?.focus(); // The button is gone.
  });
}

/** Rejects if the organisation's policy could not be read. */
export async function loadChats(): Promise<void> {
  policy = await loadAiPolicy();
}

/** Offers the chats the organisation allows for this export, or says what it requires first. */
export function renderChats(next: ChatExport): void {
  latest = next;
  if (!policy) return;
  const { chats } = policy;
  const { table, redaction, privacy } = obstacles(policy, { ...next.facts, reviewed: true });
  $("chats").hidden = !chats.length || !!next.collection?.isEmpty;
  $("chats-label").hidden = table;
  for (const button of $("chats").querySelectorAll<HTMLButtonElement>("[data-chat]")) {
    button.hidden = table || !chats.some(({ id }) => id === button.dataset.chat);
    button.disabled = redaction || privacy;
  }
  const required = new Intl.ListFormat("en").format([...(redaction ? ["redaction of everything it looks for"] : []), ...(privacy ? ["Privacy mode"] : [])]);
  const [ofTable, here] = next.collection
    ? ["some of these records", "in every record. Turn it on where it is off, then update that record in the collection"]
    : ["records of this table", "here"];
  const reason = table ? `Your organisation does not allow ${ofTable} to be opened in an AI chat.` : required ? `Your organisation requires ${required} ${here}.` : "";
  $("chats-reason").hidden = !reason;
  if ($("chats-reason-text").textContent !== reason) $("chats-reason-text").textContent = reason;
  $("chats-turn-on").hidden = table || !!next.collection;
  const confirm = $<HTMLInputElement>("chats-confirm");
  // What the user chose is kept for when it is no longer required.
  confirm.checked = policy.confirmBeforePaste || next.askFirst;
  confirm.disabled = policy.confirmBeforePaste;
  $("chats-confirm-row").hidden = table;
  $("chats-confirm-row").title = policy.confirmBeforePaste ? "Required by your organisation" : "Shows what the export holds, and asks, before it opens a chat";
}

/** Whether any chat may ever take what is on show, once what the organisation requires is turned on. */
export const canOpen = () => !!policy?.chats.length && !!latest && !obstacles(policy, { ...latest.facts, reviewed: true }).table;

function choose(chat: Chat, ready: Ready | null): void {
  if (!ready || !policy || !latest || latest.collection?.isEmpty) return;
  const { facts, summary, workNotes, mayCopy, askFirst, warning } = latest;
  const { review, ...rest } = obstacles(policy, { ...facts, reviewed: false });
  if (!isClear({ ...rest, review: false })) return; // Checked again, because bringing it up to date may have changed it.
  const go = (reviewed: boolean) => void open(chat, ready, { ...facts, reviewed }, mayCopy && policy!.clipboard);
  if (!review && !askFirst && !warning) return go(false);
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

async function open({ id: chatId, name, origins }: Chat, { text, tabId, last }: Ready, facts: PasteFacts, mayCopy: boolean): Promise<void> {
  const id = crypto.randomUUID();
  // Access comes with the extension, so Chrome asks only if the user has limited it since.
  // All three start at once: it can only ask in direct response to a click, and the popup may close at any moment.
  const copied = mayCopy ? navigator.clipboard.writeText(text).then(() => true, () => false) : Promise.resolve(false);
  const fail = async (reason: string) => {
    requests.delete(id);
    setStatus(`Not opened: ${reason}.${(await copied) ? " Copied to clipboard instead." : ""}`, true);
  };
  requests.set(id, { name, fail: (reason) => void fail(reason) });
  const accepted = ask({ type: "open-chat", request: { id, chatId, tabId, text, last, copied: mayCopy, facts } });
  const allowed = await chrome.permissions.request({ origins }).catch(() => false);
  if (!(await accepted)) return fail(`${name} could not be opened`);
  if (allowed) return;
  await ask({ type: "cancel-chat", id });
  await fail(`${name} needs your permission`);
}

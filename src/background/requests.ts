import { isClear, loadAiPolicy, obstacles } from "../shared/policy/ai-policy.ts";
import { type Chat, type ChatEndedMessage, type ChatOutcome, type ChatRequest, CHATS } from "../shared/chats.ts";
import { CHAT } from "../shared/limits.ts";
import { currentRules } from "../shared/privacy/redact.ts";
import { forgetLast, saveLast } from "../shared/export/last-export.ts";
import { read, remove, write } from "../shared/storage.ts";
import { deliver } from "./deliver.ts";

/**
 * The life of a request to open a record in a chat:
 *
 *   accepted ─┬─ access is there ───────────────────────────────┬─ under way ── ended
 *             └─ waiting for access ─┬─ given in time ──────────┘
 *                                    └─ refused, replaced or expired ── ended
 *
 * Whoever asked is told how each one ended. Only a waiting request is stored, because Chrome can stop
 * this script while it asks the user. That is in session storage, which Chrome keeps in memory only. It is
 * removed before delivery starts, so that a record can never be delivered twice.
 */

type Waiting = ChatRequest & { since: number };

const PREFIX = "pendingChat:";
/** One can wait for each chat, since access is given to a chat and not to a request. */
const keyOf = ({ chatId }: Pick<ChatRequest, "chatId">) => PREFIX + chatId;
const KEYS = CHATS.map(({ id }) => keyOf({ chatId: id }));

const underWay = new Map<string, { request: ChatRequest; stop: AbortController }>();

let turn: Promise<unknown> = Promise.resolve();
/** One step at a time, since each reads what the one before it wrote. */
function inTurn(step: () => Promise<void>): Promise<void> {
  const done = turn.then(step);
  turn = done.catch(() => {});
  return done;
}

/** Undefined if the organisation does not allow this. The popup does not offer it then, but a policy can change while a request waits. */
async function chatFor({ chatId, facts, rules }: ChatRequest): Promise<Chat | undefined> {
  const [policy, now] = await Promise.all([loadAiPolicy(), currentRules()]);
  // The text may hold what has to be redacted now.
  if (now !== rules) return undefined;
  return isClear(obstacles(policy, facts)) ? policy.chats.find(({ id }) => id === chatId) : undefined;
}
const hasAccess = ({ origins }: Chat) => chrome.permissions.contains({ origins });
const allWaiting = async () => Object.values(await read<Record<string, Waiting>>("session", KEYS)).filter((waiting) => !!waiting);

/** Nobody listens if the popup has closed, which is usual. */
const tell = (id: string, outcome: ChatOutcome) => void chrome.runtime.sendMessage({ type: "chat-ended", id, outcome } satisfies ChatEndedMessage).catch(() => {});

async function drop(waiting: Waiting, outcome: ChatOutcome): Promise<void> {
  await remove("session", keyOf(waiting));
  await chrome.alarms.clear(keyOf(waiting));
  tell(waiting.id, outcome);
}

/** Not for a tab that has closed meanwhile, which would keep it until Chrome is closed. */
async function keepLast({ tabId, chatId, last }: ChatRequest): Promise<void> {
  if (!last) return;
  try {
    await chrome.tabs.get(tabId);
    await saveLast(tabId, { ...last, to: chatId });
  } catch {
    // The next export is then of more than it needs to be, but lacks nothing.
  }
}
export const tabClosed = (tabId: number) => forgetLast(tabId);

/** Not awaited by the steps: it can take minutes, and another record may be sent meanwhile. */
async function start(chat: Chat, request: ChatRequest): Promise<void> {
  const stop = new AbortController();
  underWay.set(request.id, { request, stop });
  const outcome = await deliver(chat, request, stop.signal, async () => !!(await chatFor(request)));
  underWay.delete(request.id);
  if (outcome === "pasted") await keepLast(request);
  tell(request.id, outcome);
}

/** The user asked again for the same, so the earlier one must not turn up as well. */
async function replaceEarlier(request: ChatRequest): Promise<void> {
  for (const { request: earlier, stop } of underWay.values()) if (earlier.chatId === request.chatId && earlier.tabId === request.tabId) stop.abort();
  for (const waiting of await allWaiting()) if (waiting.chatId === request.chatId) await drop(waiting, "cancelled");
}

const isExpired = ({ since }: Waiting) => Date.now() - since >= CHAT.waitForAccess;

/** Starts those that now have access, and drops those that waited too long. */
async function review(): Promise<void> {
  for (const waiting of await allWaiting()) {
    const chat = await chatFor(waiting);
    if (!chat) await drop(waiting, "disallowed");
    else if (isExpired(waiting)) await drop(waiting, "expired");
    else if (await hasAccess(chat)) {
      await remove("session", keyOf(waiting));
      await chrome.alarms.clear(keyOf(waiting));
      void start(chat, waiting);
    }
  }
}

/** Resolves once the request is under way or waiting. Rejects if it can be neither. */
export const accept = (request: ChatRequest) =>
  inTurn(async () => {
    const chat = await chatFor(request);
    if (!chat) throw new Error("There is no such chat, or the organisation does not allow it.");
    if (await hasAccess(chat)) {
      await replaceEarlier(request).catch(() => {}); // Nothing needs to be stored for this one.
      return void start(chat, request);
    }
    await replaceEarlier(request);
    // Set first, so that nothing is ever stored without an end.
    await chrome.alarms.create(keyOf(request), { when: Date.now() + CHAT.waitForAccess });
    await write("session", { [keyOf(request)]: { ...request, since: Date.now() } satisfies Waiting });
    // Access may have been given while that was written.
    await review();
  });

export const accessGiven = () => inTurn(review);

/** Ends what is no longer allowed. If the policy cannot be read, nothing is pasted until it can be. */
export const policyChanged = () =>
  inTurn(async () => {
    for (const { request, stop } of underWay.values()) if (!(await chatFor(request))) stop.abort("disallowed" satisfies ChatOutcome);
    await review();
  });

/** Runs at the time limit itself, whether or not the user ever answers. */
export const timeIsUp = (alarm: string) =>
  inTurn(async () => {
    for (const waiting of await allWaiting()) if (keyOf(waiting) === alarm) await drop(waiting, "expired");
  });

/** Ends this request and no other, whether it waits or is under way. */
export const cancel = (id: string) =>
  inTurn(async () => {
    underWay.get(id)?.stop.abort();
    for (const waiting of await allWaiting()) if (waiting.id === id) await drop(waiting, "cancelled");
  });

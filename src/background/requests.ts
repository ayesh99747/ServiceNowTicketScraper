import { type Chat, type ChatFailedMessage, type ChatRequest, CHATS } from "../shared/chats.ts";
import { CHAT } from "../shared/limits.ts";
import { read, remove, write } from "../shared/storage.ts";
import { deliver } from "./deliver.ts";

/**
 * The life of a request to open a record in a chat:
 *
 *   accepted ─┬─ access is there ───────────────────────────────┬─ delivered ── ended
 *             └─ waiting for access ─┬─ given in time ──────────┘
 *                                    └─ refused, replaced, or too late ── dropped
 *
 * Only a waiting request is stored, because Chrome can stop this script while it asks the user. That is
 * in session storage, which Chrome keeps in memory only. It is removed before delivery starts, so that a
 * record can never be delivered twice.
 */

const WAITING_KEY = "pendingChat";
type Waiting = ChatRequest & { since: number };

let turn: Promise<unknown> = Promise.resolve();
/** One step at a time, since each reads what the one before it wrote. */
function inTurn(step: () => Promise<void>): Promise<void> {
  const done = turn.then(step);
  turn = done.catch(() => {});
  return done;
}

const chatOf = ({ chatId }: ChatRequest) => CHATS.find(({ id }) => id === chatId);
const hasAccess = ({ origins }: Chat) => chrome.permissions.contains({ origins });
const readWaiting = async () => (await read<{ [WAITING_KEY]: Waiting }>("session", WAITING_KEY))[WAITING_KEY];
const drop = () => remove("session", WAITING_KEY);

/** Not awaited by the steps: it can take minutes, and another record may be sent meanwhile. */
async function start(chat: Chat, { id, text }: ChatRequest): Promise<void> {
  if ((await deliver(chat, text)) !== "not-opened") return;
  // Whoever asked is still open, as no tab took its place.
  await chrome.runtime.sendMessage({ type: "chat-failed", id } satisfies ChatFailedMessage).catch(() => {});
}

async function startWaiting(): Promise<void> {
  const waiting = await readWaiting();
  if (!waiting) return;
  const chat = chatOf(waiting);
  const isLate = Date.now() - waiting.since > CHAT.waitForAccess;
  if (!chat || isLate) return drop();
  if (!(await hasAccess(chat))) return; // Given for something else.
  await drop();
  void start(chat, waiting);
}

/** Resolves once the request is under way or waiting. Rejects if it can be neither. */
export const accept = (request: ChatRequest) =>
  inTurn(async () => {
    const chat = chatOf(request);
    if (!chat) throw new Error("There is no such chat.");
    if (await hasAccess(chat)) {
      void start(chat, request);
      return drop().catch(() => {}); // An older one that this replaces.
    }
    await write("session", { [WAITING_KEY]: { ...request, since: Date.now() } satisfies Waiting });
    // Access may have been given while that was written.
    await startWaiting();
  });

export const accessGiven = () => inTurn(startWaiting);

/** Drops the request if it still waits. Without an id, drops whichever does. */
export const cancel = (id?: string) =>
  inTurn(async () => {
    const waiting = await readWaiting();
    if (waiting && (id === undefined || waiting.id === id)) await drop();
  });

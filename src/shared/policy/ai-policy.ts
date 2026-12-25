import { type Chat, CHATS } from "../chats.ts";
import { hasTable, propertiesOf, readPolicy, tablesOf, textsOf } from "./policy.ts";

/** What an organisation says about opening records in an AI chat. Copying a record is not covered, but see `copy-policy.ts`. */
export interface AiPolicy {
  chats: readonly Chat[];
  requireRedaction: boolean;
  requirePrivacyMode: boolean;
  /** Shows what is about to be pasted, and asks. */
  confirmBeforePaste: boolean;
  /** Asks only if there are internal work notes, and shows them. */
  reviewWorkNotes: boolean;
  /** Whether a chat button also copies the record, for when it cannot be pasted. */
  clipboard: boolean;
  blockedTables: string[];
}

/** What the policy goes by. Holds nothing of the records but the names of their tables. */
export interface PasteFacts {
  /** Of every record in the text. */
  tables: string[];
  /** Redaction is on, for every kind of value and every record. */
  redacted: boolean;
  privacy: boolean;
  /** How many internal work notes the text holds. */
  workNotes: number;
  /** The user was shown what is about to be pasted, and agreed. */
  reviewed: boolean;
}

/** Everything is allowed without a policy. A mistake in one makes it stricter, never looser. */
export async function loadAiPolicy(): Promise<AiPolicy> {
  const given = await readPolicy("aiProviders");
  const isWrong = given !== undefined && (typeof given !== "object" || given === null || Array.isArray(given));
  const { allowed, blockedTables, allowClipboardFallback: clipboard, ...rest } = propertiesOf(given);
  const isOn = (name: string) => rest[name] !== undefined && rest[name] !== false;
  const ids = textsOf(allowed).map((id) => id.trim().toLowerCase());
  return {
    chats: isWrong ? [] : allowed === undefined ? CHATS : CHATS.filter(({ id }) => ids.includes(id)),
    requireRedaction: isOn("requireRedaction"),
    requirePrivacyMode: isOn("requirePrivacyMode"),
    confirmBeforePaste: isOn("confirmBeforePaste"),
    reviewWorkNotes: isOn("reviewWorkNotes"),
    clipboard: clipboard === undefined || clipboard === true,
    blockedTables: tablesOf(blockedTables),
  };
}

/** What still stands in the way of pasting, if anything. */
export interface Obstacles {
  table: boolean;
  redaction: boolean;
  privacy: boolean;
  review: boolean;
}

/** The one place that decides. The popup asks it what to show, and the background script asks again before it opens a chat. */
export function obstacles(policy: AiPolicy, { tables, redacted, privacy, workNotes, reviewed }: PasteFacts): Obstacles {
  return {
    table: tables.some((table) => hasTable(policy.blockedTables, table)),
    redaction: policy.requireRedaction && !redacted,
    privacy: policy.requirePrivacyMode && !privacy,
    review: !reviewed && (policy.confirmBeforePaste || (policy.reviewWorkNotes && workNotes > 0)),
  };
}
export const isClear = (found: Obstacles) => !Object.values(found).includes(true);

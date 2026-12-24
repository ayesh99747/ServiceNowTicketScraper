import type { ActivityKind } from "../../shared/types.ts";
import { singleLine } from "../dom.ts";

/** Names of the platform's own two journal fields, which every task table inherits. */
const JOURNAL_KINDS: Record<string, ActivityKind> = { comments: "comment", work_notes: "work_note" };

export const isStandardJournal = (fieldName: string) => Object.hasOwn(JOURNAL_KINDS, fieldName);

/** "Work notes (Internal Only)" on the form is plain "Work notes" on an entry. */
const normalize = (label: string) => singleLine(label.replace(/\([^)]*\)/g, "")).toLowerCase();

/**
 * Entries say what they are only through a translated, renamable label. The page also shows that
 * label next to the field's real name, so adapters teach the mapping from there. English is the fallback.
 */
export class JournalLabels {
  #kinds = new Map<string, ActivityKind>([
    ["additional comments", "comment"],
    ["work notes", "work_note"],
  ]);

  learn(fieldName: string, label: string): void {
    const key = normalize(label);
    if (key && isStandardJournal(fieldName)) this.#kinds.set(key, JOURNAL_KINDS[fieldName]!);
  }

  /** Undefined for a label we cannot vouch for, which must never be presented as customer-facing. */
  kindOf(label: string): ActivityKind | undefined {
    return this.#kinds.get(normalize(label));
  }
}

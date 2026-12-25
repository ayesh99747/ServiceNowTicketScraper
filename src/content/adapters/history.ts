import { parseTimestamp, type DateFormat } from "../../shared/activity/chronology.ts";

/** Signs of missing activity that mean the same in every interface. */

/** ServiceNow's default for `glide.history.max_entries`, beyond which older entries are dropped silently. */
const DEFAULT_ENTRY_LIMIT = 250;
const DAY_MS = 86_400_000;

export const UNCERTAIN_ORDER =
  "The dates could not be read with certainty, so entries are ordered on the assumption that the page lists the newest first.";

export const plural = (n: number, noun: string, many = `${noun}s`) => `${n} ${n === 1 ? noun : many}`;

export function entryLimitWarning(total: number): string[] {
  if (total < DEFAULT_ENTRY_LIMIT) return [];
  return [`${total} entries are loaded, which reaches ServiceNow's default display limit of ${DEFAULT_ENTRY_LIMIT}. Older ones may be missing.`];
}

/** Leaves out the creation date, which the user may have deselected. Takes timestamps as displayed. Says nothing unless their format is known. */
export function creationGapWarning(oldest: string, createdOn: string, format: DateFormat | null): string[] {
  const oldestTime = format && parseTimestamp(oldest, format);
  const createdTime = format && parseTimestamp(createdOn, format);
  if (!oldestTime || !createdTime || oldestTime - createdTime <= DAY_MS) return [];
  return [`The oldest loaded entry is from ${oldest}, but the record was created more than a day before that. Earlier activity may be missing.`];
}

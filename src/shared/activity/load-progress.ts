import type { RecordSnapshot } from "../types.ts";

export interface LoadProgress {
  fields: { loaded: number; total: number };
  /** Null when there is no activity stream. The total is null while the page does not reveal it. */
  activity: { loaded: number; total: number | null } | null;
  /** Of fields and entries together. Null without a total to measure by, and 100 only when nothing is missing. */
  percent: number | null;
}

export function loadProgress({ fields, activity }: RecordSnapshot): LoadProgress {
  const loadedFields = fields.filter((field) => !field.unread).length;
  const { entries, unread, listing, present } = activity;
  const isOpenEnded = !!listing?.windowed && !listing.reachedEnd && !unread;
  const loaded = loadedFields + entries.length;
  const total = fields.length + entries.length + unread;
  return {
    fields: { loaded: loadedFields, total: fields.length },
    activity: present ? { loaded: entries.length, total: isOpenEnded ? null : entries.length + unread } : null,
    percent: isOpenEnded || !total ? null : Math.floor((100 * loaded) / total),
  };
}

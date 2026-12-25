import { resolveChronology } from "../../../shared/activity/chronology.ts";
import { isFuller, know, pairUp } from "../../../shared/activity/pairing.ts";
import type { ActivityEntry, ActivityHistory, ActivityListing } from "../../../shared/types.ts";
import { creationGapWarning, entryLimitWarning, plural, UNCERTAIN_ORDER } from "../history.ts";

/** Takes entries in page order, which is newest first unless their dates say otherwise. */
export function buildHistory(found: ActivityEntry[], listing: ActivityListing, loading: boolean, createdOn: string): ActivityHistory {
  const chronology = resolveChronology(found.map(({ timestamp }) => timestamp));
  const entries = chronology.order.map((i) => found[i]!);
  const { stated, listed, unloaded, windowed, reachedEnd } = listing;
  // Having more entries than are listed means the page drops them, so its list is no guide to the total.
  const known = stated ? Math.max(stated, listed) : listed;
  const unread = stated || listed >= entries.length ? Math.max(0, known - entries.length) : unloaded;
  const total = entries.length + unread;

  const warnings: string[] = [];
  if (loading) warnings.push("The activity stream is still loading.");
  if (unread) warnings.push(`${entries.length} of ${plural(total, "activity entry", "activity entries")} loaded. The rest are missing from this export.`);
  const unseen = windowed && !reachedEnd && !unread;
  if (unseen) warnings.push("The page only holds the activity near where you have scrolled to, so other entries are missing from this export.");
  if (stated && entries.length > known) warnings.push(`${entries.length} entries were collected, but the page now says there are ${stated}. Some may have been edited or removed since.`);
  const shortened = entries.filter((entry) => entry.shortened).length;
  if (shortened) warnings.push(`${plural(shortened, "entry is", "entries are")} shortened on the page. Expand all posts there to be sure of the full text.`);
  warnings.push(...entryLimitWarning(total));
  if (!unread && !unseen) warnings.push(...creationGapWarning(entries[0]?.timestamp ?? "", createdOn, chronology.format));
  const incomplete = warnings.length > 0;
  if (!chronology.certain) warnings.push(UNCERTAIN_ORDER);
  return { present: true, loading, unread, entries, warnings, incomplete, listing };
}

/** Whether the page is known to list only some of the entries, so that one may be missing just because of scrolling. */
const holdsOnlySome = ({ listing, loading }: ActivityHistory) => !!listing && (loading || listing.windowed || listing.unloaded > 0 || listing.listed < listing.stated);

/**
 * Adds back entries seen earlier that the page has since dropped. Each entry is paired with at most
 * one from before, so two identical posts on the page stay two.
 *
 * An entry can also be missing because someone edited or removed it, and must then stay gone. So this
 * adds back only what scrolling can explain: nothing if the page lists everything, and nothing from
 * between two entries that are both still there, since a page drops entries from the ends.
 */
export function keepEntries(next: ActivityHistory, previous: ActivityHistory, createdOn: string): ActivityHistory {
  if (!previous.listing) return next;
  // The stream can vanish for a moment while the page rebuilds it.
  if (!next.listing) return previous;
  const before = previous.entries.map(know);
  const pairs = pairUp(next.entries.map(know), before);
  const taken = new Set(pairs.values());

  // Both lists are oldest first. Where neither fixes the order, what appeared later is older,
  // because the page is read downwards from the newest.
  const merged: ActivityEntry[] = [];
  let upTo = 0;
  const partial = holdsOnlySome(next);
  const [first, last] = [Math.min(...taken), Math.max(...taken)];
  const matched = new Set([...taken].map((k) => before[k]!.whole));
  const wasScrolledAway = (k: number) => {
    const isBetween = k > first && k < last;
    // An entry with a twin may be the one still there. One not loaded yet may be any of them.
    return partial && (!isBetween || next.listing!.unloaded > 0 || matched.has(before[k]!.whole));
  };
  const addDropped = (end: number) => {
    for (; upTo < end; upTo++) if (!taken.has(upTo) && wasScrolledAway(upTo)) merged.push(previous.entries[upTo]!);
  };
  next.entries.forEach((now, i) => {
    const j = pairs.get(i);
    if (j === undefined) return void merged.push(now);
    addDropped(j);
    upTo = Math.max(upTo, j + 1);
    const earlier = previous.entries[j]!;
    merged.push(isFuller(earlier, now) && !isFuller(now, earlier) ? earlier : now);
  });
  addDropped(previous.entries.length);

  const listing = { ...next.listing, stated: next.listing.stated || previous.listing.stated, reachedEnd: !!(next.listing.reachedEnd || previous.listing.reachedEnd) };
  return buildHistory(merged.toReversed(), listing, next.loading, createdOn);
}

import type { ActivityEntry } from "../types.ts";

/** Tells which activity entries of one look at a page are the same as those of an earlier one. */

/** "2h ago" changes from one look to the next, so only a real date can tell entries apart. */
const dateOf = ({ timestamp }: ActivityEntry) => (/\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}|[a-z]{3}.*\d{4}/i.test(timestamp) ? timestamp : "");
const headOf = (entry: ActivityEntry) => JSON.stringify([entry.author, entry.label, dateOf(entry)]);
const bodyOf = (entry: ActivityEntry) => JSON.stringify([entry.text, entry.changes]);
/** A post can be read once shortened, or before its email body arrives, and again in full. */
const canBeFuller = (entry: ActivityEntry) => (entry.shortened || (entry.kind === "email" && !entry.text)) && !entry.changes.length;
export const isFuller = (a: ActivityEntry, b: ActivityEntry) => canBeFuller(b) && a.text.startsWith(b.text.replace(/\s*(\.{3}|…)$/, ""));

/** What entries are compared by, worked out once for each. */
export interface Known {
  entry: ActivityEntry;
  head: string;
  /** The head and everything the entry says. */
  whole: string;
}
export const know = (entry: ActivityEntry): Known => {
  const head = headOf(entry);
  return { entry, head, whole: head + bodyOf(entry) };
};

/** Hands out positions under each key from the first on, passing over those already taken. */
class Positions {
  #lists = new Map<string, { at: number; positions: number[] }>();
  #taken: ReadonlySet<number>;
  constructor(taken: ReadonlySet<number>) {
    this.#taken = taken;
  }
  add(key: string, position: number): void {
    const list = this.#lists.get(key);
    if (list) list.positions.push(position);
    else this.#lists.set(key, { at: 0, positions: [position] });
  }
  first(key: string): number | undefined {
    const list = this.#lists.get(key);
    // What is taken stays taken, so there is no need to look at it again.
    while (list && this.#taken.has(list.positions[list.at]!)) list.at++;
    return list?.positions[list.at];
  }
  /** The first that also passes a test, for when the key alone does not settle it. */
  find(key: string, test: (position: number) => boolean): number | undefined {
    return this.#lists.get(key)?.positions.find((position) => !this.#taken.has(position) && test(position));
  }
}

/**
 * Pairs entries with the same ones from before, as position now to position before. Each is paired
 * with at most one, the first that fits, so two identical posts stay two. Looks them up rather than
 * comparing all with all, because this runs on every change to a page that can hold a thousand.
 */
export function pairUp(now: Known[], before: Known[]): Map<number, number> {
  const pairs = new Map<number, number>();
  const taken = new Set<number>();
  const pair = (find: (known: Known) => number | undefined) =>
    now.forEach((known, i) => {
      const j = pairs.has(i) ? undefined : find(known);
      if (j === undefined) return;
      pairs.set(i, j);
      taken.add(j);
    });
  const [byId, byWhole, byWholeWithoutId, byHead, shortenedByHead] = Array.from({ length: 5 }, () => new Positions(taken)) as [Positions, Positions, Positions, Positions, Positions];
  before.forEach(({ entry, head, whole }, j) => {
    if (entry.id) byId.add(head + entry.id, j);
    else byWholeWithoutId.add(whole, j);
    byWhole.add(whole, j);
    byHead.add(head, j);
    if (canBeFuller(entry)) shortenedByHead.add(head, j);
  });

  pair(({ entry, head }) => (entry.id ? byId.first(head + entry.id) : undefined));
  // Any with the same identifier have been paired by now, so one that is left has another or none.
  pair(({ entry, whole }) => (entry.id ? byWholeWithoutId : byWhole).first(whole));
  pair(({ entry, head }) => {
    const candidates = canBeFuller(entry) ? byHead : shortenedByHead;
    return candidates.find(head, (j) => {
      const other = before[j]!.entry;
      return !(entry.id && other.id) && (isFuller(entry, other) || isFuller(other, entry));
    });
  });
  return pairs;
}

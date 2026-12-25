import { digest } from "../digest.ts";
import { know, type Known, pairUp } from "./pairing.ts";
import type { ActivityEntry } from "../types.ts";

/**
 * Gives every entry a key that no other entry of the record has, so that choosing one never chooses
 * another. An entry seen before keeps its key, even if more of its text has loaded since. A new one gets
 * a key made from all it says, with a number to tell apart those that say exactly the same. That way it
 * gets the same key again if the page loses the record for a moment.
 */
export function withKeys(entries: ActivityEntry[], earlier: ActivityEntry[]): ActivityEntry[] {
  const known = entries.map(know);
  const pairs = pairUp(known, earlier.map(know));
  const used = new Set([...pairs.values()].map((j) => earlier[j]!.key!));
  const newKey = ({ entry, whole }: Known) => {
    const base = digest(JSON.stringify([entry.id, entry.kind, whole]));
    let key = base;
    for (let n = 2; used.has(key); n++) key = `${base}:${n}`;
    used.add(key);
    return key;
  };
  return known.map((of, i) => ({ ...of.entry, key: pairs.has(i) ? earlier[pairs.get(i)!]!.key! : newKey(of) }));
}

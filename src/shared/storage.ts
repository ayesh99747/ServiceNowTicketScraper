/** Everything the extension stores goes through here, so that a failure always arrives as an error the user can be told about. */

type Area = "local" | "session";

/** Its message is meant for the user. */
export class StorageError extends Error {
  override name = "StorageError";
}

export async function read<T extends Record<string, unknown>>(area: Area, keys: string | string[]): Promise<Partial<T>> {
  try {
    return await chrome.storage[area].get<Partial<T>>(keys);
  } catch (cause) {
    throw new StorageError("Your settings could not be read.", { cause });
  }
}

/** What this page saved and has not yet heard back about, by key and in order. Undefined for what it removed. */
const own = new Map<string, (string | undefined)[]>();
/** The same however the keys are ordered, since Chrome sorts them. */
const canonical = (value: unknown): string | undefined =>
  JSON.stringify(value, (_, part) => (part && typeof part === "object" && !Array.isArray(part) ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1))) : part));

function expect(area: Area, items: Record<string, unknown>): () => void {
  if (area !== "local") return () => {};
  const added = Object.entries(items).map(([key, value]) => {
    const entry = canonical(value);
    own.set(key, [...(own.get(key) ?? []), entry]);
    return { key, entry };
  });
  return () => {
    for (const { key, entry } of added) {
      const left = own.get(key) ?? [];
      const at = left.lastIndexOf(entry);
      if (at >= 0) own.set(key, left.toSpliced(at, 1));
    }
  };
}

/** Whether this page made the change itself. */
function isOwn(key: string, value: unknown): boolean {
  const waiting = own.get(key) ?? [];
  const at = waiting.indexOf(canonical(value));
  // Those before it changed nothing, so there was no news of them. After a change from elsewhere, none of it can be relied on.
  own.set(key, at < 0 ? [] : waiting.slice(at + 1));
  return at >= 0;
}

/** Calls back when another window changes what is saved, and not for what this one saves. */
export function onChangeElsewhere(callback: () => void): void {
  chrome.storage.local.onChanged.addListener((changes) => {
    const foreign = Object.entries(changes).filter(([key, { newValue }]) => !isOwn(key, newValue));
    if (foreign.length) callback();
  });
}

export async function write(area: Area, items: Record<string, unknown>): Promise<void> {
  const undo = expect(area, items);
  try {
    await chrome.storage[area].set(items);
  } catch (cause) {
    undo();
    const isFull = /quota/i.test(String(cause));
    if (isFull && area === "session") throw new StorageError("There is no room left in memory. Remove records from your collections.", { cause });
    throw new StorageError(isFull ? "There is no room left to save this. Delete presets or prompts you no longer need." : "This could not be saved.", { cause });
  }
}

export async function remove(area: Area, keys: string | string[]): Promise<void> {
  const undo = expect(area, Object.fromEntries([keys].flat().map((key) => [key, undefined])));
  try {
    await chrome.storage[area].remove(keys);
  } catch (cause) {
    undo();
    throw new StorageError("This could not be removed.", { cause });
  }
}

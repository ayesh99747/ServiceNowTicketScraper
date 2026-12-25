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

export async function write(area: Area, items: Record<string, unknown>): Promise<void> {
  try {
    await chrome.storage[area].set(items);
  } catch (cause) {
    const isFull = /quota/i.test(String(cause));
    if (isFull && area === "session") throw new StorageError("There is no room left in memory. Remove records from your collections.", { cause });
    throw new StorageError(isFull ? "There is no room left to save this. Delete presets or prompts you no longer need." : "This could not be saved.", { cause });
  }
}

export async function remove(area: Area, keys: string | string[]): Promise<void> {
  try {
    await chrome.storage[area].remove(keys);
  } catch (cause) {
    throw new StorageError("This could not be removed.", { cause });
  }
}

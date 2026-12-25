import { selectEntries } from "../shared/activity-filter.ts";
import { collect, type Collection, collectionKey, loadCollection, move, updateCollection } from "../shared/collection.ts";
import { COLLECTION } from "../shared/limits.ts";
import { currentRules, withPolicy } from "../shared/redact.ts";
import { StorageError } from "../shared/storage.ts";
import { closeReview } from "./chat-review.ts";
import { collectionState, renderWaysIn, setCollectionState, setUpCollectionPanel } from "./collection-panel.ts";
import { $ } from "./dom.ts";
import { canExport, renderOutput } from "./export-controller.ts";
import { messageOf, setStatus } from "./problems.ts";
import { session } from "./record-session.ts";
import { isCollecting, showCollecting } from "./view.ts";

/** Adds the record on screen to its instance's collection when the user asks, and changes what is in it. */

let instance = "";
let confirming = false;
let back = () => {};

function render(): void {
  renderWaysIn(session.recordId);
  if (!isCollecting()) return;
  $("collection-clear").textContent = confirming ? "Confirm: remove all" : "Remove all";
  if (collectionState().collection) renderOutput();
  else close();
}

function show(collection: Collection | null): void {
  // What was to be agreed to may no longer be what is selected.
  if (isCollecting()) closeReview();
  setCollectionState({ collection });
  render();
}

/** Shows the collection of the instance the user is on, and no other. Null while a page is loading and has not said. */
export function followInstance(next: string | null): void {
  if (next === instance || next === null) return renderWaysIn(session.recordId);
  instance = next;
  if (isCollecting()) close();
  setCollectionState({ collection: null });
  renderWaysIn(session.recordId);
  if (!next) return;
  // Without it there is just nothing to offer. Adding a record reads it again, and says if that fails.
  loadCollection(next).then((collection) => instance === next && show(collection), () => {});
}

/** `place` is the instance it is for. The user can go to another while this waits, and is then told nothing. */
async function change(update: (collection: Collection) => Collection, place = instance): Promise<boolean> {
  confirming = false;
  try {
    const collection = await updateCollection(place, update);
    if (instance === place) show(collection);
    return true;
  } catch (error) {
    if (instance !== place) return false;
    render(); // Puts the box back that was ticked.
    setStatus(messageOf(error), true);
    return false;
  }
}

async function addCurrent(): Promise<void> {
  const { current, narrowing, recordId: identity } = session;
  const place = current?.place.instance;
  if (!current || !place) return;
  const button = $<HTMLButtonElement>("collect");
  const { record, prefs, policy } = current;
  const now = new Date();
  const { enabled, kinds } = withPolicy(current.redaction, policy);
  // Taken at the click, since the page can move on to another record while the collection is read.
  const addition = { record, identity, prefs, now, selection: selectEntries(record, prefs, narrowing, now), redact: session.redactor(current), redaction: enabled ? { looksForAll: Object.values(kinds).every(Boolean) } : null, rules: policy.rules };
  const added = canExport() ? "Added to the collection" : "Added to the collection, to compare only";
  button.disabled = true;
  try {
    // Should they change after this, the record goes in under the old ones, and so cannot be used.
    if ((await currentRules()) !== policy.rules) throw new StorageError("Not added: your organisation's redaction rules have just changed. Try again.");
    if ((await change((collection) => collect(collection, addition), place)) && instance === place) setStatus(added);
  } catch (error) {
    if (instance === place) setStatus(messageOf(error), true);
  } finally {
    button.disabled = false;
  }
}

/** Reads the organisation's rules again, since they decide which records may be used. Rejects if they could not be read. */
export async function refreshCollection(): Promise<void> {
  setCollectionState({ rules: await currentRules() });
  if (isCollecting()) render();
}

async function open(ready: () => Promise<unknown>): Promise<void> {
  try {
    await Promise.all([ready(), refreshCollection()]);
  } catch (error) {
    return setStatus(messageOf(error), true);
  }
  if (!collectionState().collection) return;
  confirming = false;
  setCollectionState({ comparing: false });
  closeReview();
  showCollecting(true);
  render();
  $("collection-close").focus();
}

function close(): void {
  if (!isCollecting()) return;
  closeReview();
  setCollectionState({ comparing: false });
  showCollecting(false);
  back();
}
export const closeCollection = close;

/** `ready` resolves when the settings that are the same for every record are there. `back` draws what was there before. */
export function setUpCollection(given: { ready(): Promise<unknown>; back(): void }): void {
  back = given.back;
  setUpCollectionPanel({
    select: (key, selected) => void change((collection) => ({ ...collection, records: collection.records.map((record) => (record.key === key ? { ...record, selected } : record)) })),
    remove: (key) => void change((collection) => ({ ...collection, records: collection.records.filter((record) => record.key !== key) })),
    move: (key, by) => void change((collection) => move(collection, key, by)),
    makePrimary: (key, on) => void change((collection) => ({ ...collection, primary: on ? key : null })),
    refresh: () => void addCurrent(),
  });
  const about = $<HTMLInputElement>("collection-about");
  about.maxLength = COLLECTION.relationshipLength;
  about.addEventListener("input", () => {
    const { collection } = collectionState();
    if (!collection) return;
    const relationship = about.value;
    // Shown at once, since the user may go straight on to copy.
    setCollectionState({ collection: { ...collection, relationship } });
    render();
    void change((latest) => (latest.records.length ? { ...latest, relationship } : latest));
  });
  $("collect").addEventListener("click", () => void addCurrent());
  for (const button of document.querySelectorAll(".open-collection")) button.addEventListener("click", () => void open(given.ready));
  $("collection-close").addEventListener("click", close);
  for (const [id, comparing] of [["collection-compare", true], ["collection-export", false]] as const) {
    $(id).addEventListener("click", () => {
      setCollectionState({ comparing });
      render();
    });
  }
  $("collection-clear").addEventListener("click", () => {
    if (confirming) return void change((collection) => ({ ...collection, records: [] }));
    confirming = true;
    render();
  });
  // Another window can be adding to the same collection.
  chrome.storage.session.onChanged.addListener((changes) => {
    const changed = instance && changes[collectionKey(instance)];
    if (!changed) return;
    const next = (changed.newValue as Collection | undefined) ?? null;
    if (JSON.stringify(next) !== JSON.stringify(collectionState().collection)) show(next);
  });
}

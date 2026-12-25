import { collect, type Collection, collectionKey, isOwn, loadCollection, move, updateCollection } from "../../shared/collection/collection.ts";
import { COLLECTION } from "../../shared/limits.ts";
import { currentRules } from "../../shared/privacy/redact.ts";
import { StorageError } from "../../shared/storage.ts";
import { closeReview } from "../components/chat-review.ts";
import { collectionState, renderWaysIn, setCollectionState, setUpCollectionPanel } from "../components/collection-panel.ts";
import { $ } from "../dom.ts";
import { canExport, renderOutput, renderSoon, takeCurrent } from "./export-controller.ts";
import { messageOf, setStatus } from "../problems.ts";
import { session } from "../session/record-session.ts";
import { isCollecting, showCollecting } from "../view.ts";

/** Adds the record on screen to its instance's collection when the user asks, and changes what is in it. */

let instance = "";
let confirming = false;
let back = () => {};
/** How the records are related, by instance, while it is on its way to storage. Newer than what comes back from there. */
const typed = new Map<string, string>();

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
  const relationship = typed.get(instance);
  setCollectionState({ collection: collection && relationship !== undefined ? { ...collection, relationship } : collection });
  render();
}

let saving = false;
/** Saves at once, since the popup can close at any moment, but only the latest while a save is under way. It is on show already. */
async function saveTyped(): Promise<void> {
  if (saving) return;
  saving = true;
  for (let next = [...typed][0]; next; next = [...typed][0]) {
    const [place, relationship] = next;
    try {
      await updateCollection(place, (latest) => (latest.records.length ? { ...latest, relationship } : latest));
    } catch (error) {
      if (instance === place) setStatus(messageOf(error), true);
    }
    if (typed.get(place) === relationship) typed.delete(place);
  }
  saving = false;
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
  const { current } = session;
  // Taken at the click, since the page can move on to another record while the collection is read.
  const taken = takeCurrent();
  const place = current?.place.instance;
  if (!current || !taken || !place) return;
  const button = $<HTMLButtonElement>("collect");
  const { record, prefs } = current;
  const { rules, recordId: identity, selection, redaction, takenAt: now } = taken;
  // The same selection, but written anew: a value has to get the placeholder it has in the rest of the collection.
  const addition = { record, identity, prefs, now, selection, redact: session.redactor(current), redaction, rules };
  const added = canExport(taken) ? "Added to the collection" : "Added to the collection, to compare only";
  button.disabled = true;
  try {
    // Should they change after this, the record goes in under the old ones, and so cannot be used.
    if ((await currentRules()) !== rules) throw new StorageError("Not added: your organisation's redaction rules have just changed. Try again.");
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
    // Known at once, since the user may go straight on to copy. Only drawing it can wait.
    setCollectionState({ collection: { ...collection, relationship } });
    renderSoon();
    typed.set(instance, relationship);
    void saveTyped();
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
    // Whoever saved it here shows it, and would only be interrupted.
    if (next ? !isOwn(next) : collectionState().collection) show(next);
  });
}

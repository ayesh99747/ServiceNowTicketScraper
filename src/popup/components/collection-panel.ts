import { type Collected, type Collection, isIn, isStale } from "../../shared/collection/collection.ts";
import { type Cell, compare, type Row } from "../../shared/collection/compare.ts";
import { COLLECTION } from "../../shared/limits.ts";
import { estimateTokens } from "../../shared/export/tokens.ts";
import { $, element } from "../dom.ts";

/** Draws the collection of the instance on show, and the way to it. */

export interface CollectionState {
  collection: Collection | null;
  /** What the organisation says about redaction now. */
  rules: string;
  comparing: boolean;
}
let state: CollectionState = { collection: null, rules: "", comparing: false };
export const collectionState = (): Readonly<CollectionState> => state;
export function setCollectionState(change: Partial<CollectionState>): void {
  state = { ...state, ...change };
}

const isOutdated = ({ rules }: Collected) => rules !== state.rules;
/** Those to compare or export. One from before the organisation changed its rules cannot be used until it is added again. */
export const chosenRecords = (): Collected[] => state.collection?.records.filter((record) => record.selected && !isOutdated(record)) ?? [];

export interface CollectionActions {
  select(key: string, selected: boolean): void;
  remove(key: string): void;
  move(key: string, by: -1 | 1): void;
  /** Marks the one the others are about, or takes that back. */
  makePrimary(key: string, on: boolean): void;
  /** Adds the record on screen again, as it is now. */
  refresh(): void;
}
/** The record on screen, to tell whether it has changed since it was added. */
export type OnScreen = { identity: string; mark: string } | null;
let actions: CollectionActions;
export const setUpCollectionPanel = (given: CollectionActions) => void (actions = given);

const plural = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;
const nameOf = ({ doc }: Collected) => doc.identifier || "No number";
const timeOf = ({ doc }: Collected) => new Date(doc.exportedAt).toLocaleTimeString(undefined, { timeStyle: "short" });

/** The ways in, which are offered as soon as there is something to see. */
export function renderWaysIn(recordId: string): void {
  const count = state.collection?.records.length ?? 0;
  for (const button of document.querySelectorAll<HTMLElement>(".open-collection")) {
    button.hidden = !count;
    button.textContent = `Collection (${count})`;
  }
  $("collect").textContent = isIn(state.collection, recordId) ? "Update in collection" : "Add to collection";
}

function row(record: Collected, i: number, all: Collected[], onScreen: OnScreen): HTMLElement {
  const { doc, key } = record;
  const name = nameOf(record);
  const isPrimary = state.collection!.primary === key;
  const isOld = !!onScreen && isStale(state.collection!, record, onScreen);
  const tool = (act: string, text: string, label: string, onClick: () => void) => {
    const button = element("button", text, "link") as HTMLButtonElement;
    button.type = "button";
    button.ariaLabel = button.title = label;
    Object.assign(button.dataset, { key, act });
    button.addEventListener("click", onClick);
    return button;
  };
  const item = element("li");
  const label = element("label");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = record.selected && !isOutdated(record);
  box.disabled = isOutdated(record);
  Object.assign(box.dataset, { key, act: "select" });
  box.addEventListener("change", () => actions.select(key, box.checked));
  const text = element("span");
  // Tells records apart where the number was left out.
  const about = doc.fields.find(({ name }) => name === "short_description")?.value;
  const tokens = estimateTokens(JSON.stringify([doc.fields.map(({ label: name, value }) => [name, value]), doc.entries, doc.attachments]));
  text.append(
    element("b", nameOf(record)),
    ` ${doc.tableLabel}`,
    ...(about ? [element("span", about)] : []),
    element("span", [`Added ${timeOf(record)}`, `~${tokens.toLocaleString()} tokens`, ...(isPrimary ? ["primary"] : []), record.redaction ? "redacted" : "not redacted", ...(doc.partial ? ["incomplete"] : [])].join(", "), "muted"),
    ...(isOutdated(record) ? [element("span", "Your organisation's redaction rules have changed. Open this record and add it again.", "warn")] : []),
    ...(isOld ? [element("span", "The page has changed since. Update it to include that.", "warn")] : []),
  );
  label.append(box, text);
  const tools = element("div", "", "tools");
  const star = tool("primary", isPrimary ? "★" : "☆", `${name} is the primary record`, () => actions.makePrimary(key, !isPrimary));
  star.ariaPressed = String(isPrimary);
  const [up, down] = [tool("up", "↑", `Move ${name} up`, () => actions.move(key, -1)), tool("down", "↓", `Move ${name} down`, () => actions.move(key, 1))];
  up.disabled = i === 0;
  down.disabled = i === all.length - 1;
  const order = element("div", "", "order");
  order.append(star, up, down);
  tools.append(tool("remove", "Remove", `Remove ${name}`, () => actions.remove(key)), ...(isOld ? [tool("refresh", "Update", `Update ${name}`, () => actions.refresh())] : []), order);
  item.append(label, tools);
  return item;
}

/** By the list of records, which is replaced whenever any of them changes. They can take megabytes, so they are not measured for anything else. */
const sizes = new WeakMap<Collected[], number>();
function sizeOf({ records, ...rest }: Collection): number {
  const size = sizes.get(records) ?? JSON.stringify(records).length;
  sizes.set(records, size);
  return size + JSON.stringify(rest).length;
}

/** `tokens` is the size of the whole export. */
export function renderList(tokens: number, onScreen: OnScreen): void {
  const records = state.collection?.records ?? [];
  const chosen = chosenRecords();
  const list = $("collection-list");
  const { key = "", act } = (document.activeElement as HTMLElement | null)?.dataset ?? {};
  const scrolled = list.scrollTop;
  list.replaceChildren(...records.map((record, i) => row(record, i, records, onScreen)));
  list.scrollTop = scrolled;
  if (act) {
    const controls = [...list.querySelectorAll<HTMLButtonElement | HTMLInputElement>(`[data-key="${CSS.escape(key)}"]`)];
    // One that has reached the end cannot be moved on, but can go back.
    (controls.find((control) => control.dataset.act === act && !control.disabled) ?? controls.find((control) => ["up", "down"].includes(control.dataset.act!) && !control.disabled) ?? controls[0])?.focus();
  }
  const about = $<HTMLInputElement>("collection-about");
  if (document.activeElement !== about) about.value = state.collection?.relationship ?? "";
  $("collection-space").textContent = `${Math.ceil(((state.collection ? sizeOf(state.collection) : 0) / COLLECTION.size) * 100)}% of the room for this collection is used.`;
  $("collection-total").textContent = chosen.length ? `${plural(chosen.length, "record")}, ~${tokens.toLocaleString()} tokens together` : "Nothing selected";
  for (const [id, pressed] of [["collection-compare", state.comparing], ["collection-export", !state.comparing]] as const) $(id).ariaPressed = String(pressed);
}

function cellOf({ text, notLoaded, shared }: Cell): HTMLElement {
  const cell = element("td", "", shared ? "shared" : "");
  const inner = element("span", notLoaded ? "Not loaded" : text || "–", text ? "text" : "muted");
  if (text) inner.title = text;
  cell.append(inner);
  return cell;
}

export function renderComparison(): void {
  const box = $("comparison");
  // It is only to look at, so the style sheet hides what is for exporting.
  document.documentElement.classList.toggle("comparing", state.comparing);
  const records = chosenRecords();
  if (!state.comparing || records.length < 2) {
    box.replaceChildren(...(state.comparing ? [element("p", "Select at least two records to compare.", "muted")] : []));
    return;
  }
  const { same, shared, different, single } = compare(records);
  const heading = (text: string) => {
    const th = element("th", text) as HTMLTableCellElement;
    th.scope = "col";
    return th;
  };
  const group = (title: string, rows: Row[]) => {
    if (!rows.length) return [];
    const body = element("tbody");
    const top = element("tr", "", "group");
    const th = element("th", `${title} (${rows.length})`) as HTMLTableCellElement;
    th.scope = "rowgroup";
    th.colSpan = records.length + 1;
    top.append(th);
    body.append(
      top,
      ...rows.map(({ label, name, cells }) => {
        const tr = element("tr");
        const head = element("th", label) as HTMLTableCellElement;
        head.scope = "row";
        head.title = name;
        tr.append(head, ...cells.map(cellOf));
        return tr;
      }),
    );
    return [body];
  };
  const table = element("table");
  const head = element("thead");
  const top = element("tr");
  top.append(heading("Field"), ...records.map((record) => heading(`${nameOf(record)} ${record.doc.tableLabel}`)));
  head.append(top);
  table.append(head, ...group("The same in every record", same), ...group("Shared by some", shared), ...group("Different", different));
  const isAny = same.length + shared.length + different.length > 0;
  const notes = [
    isAny ? "Values in bold occur in more than one record. A dash means the field is empty, left out or not on that form." : "These records have no fields in common.",
    ...(single ? [`${plural(single, "field")} with a value in only one record ${single === 1 ? "is" : "are"} not shown.`] : []),
  ];
  box.replaceChildren(...(isAny ? [table] : []), element("p", notes.join(" "), "muted"));
}

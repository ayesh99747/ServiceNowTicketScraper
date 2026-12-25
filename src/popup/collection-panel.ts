import { type Collected, type Collection, isIn } from "../shared/collection.ts";
import { type Cell, compare, type Row } from "../shared/compare.ts";
import { estimateTokens } from "../shared/tokens.ts";
import { $, element } from "./dom.ts";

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
}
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

function row(record: Collected): HTMLElement {
  const { doc, key } = record;
  const item = element("li");
  const label = element("label");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = record.selected && !isOutdated(record);
  box.disabled = isOutdated(record);
  box.dataset.key = key;
  box.addEventListener("change", () => actions.select(key, box.checked));
  const text = element("span");
  // Tells records apart where the number was left out.
  const about = doc.fields.find(({ name }) => name === "short_description")?.value;
  const tokens = estimateTokens(JSON.stringify([doc.fields.map(({ label: name, value }) => [name, value]), doc.entries, doc.attachments]));
  text.append(
    element("b", nameOf(record)),
    ` ${doc.tableLabel}`,
    ...(about ? [element("span", about)] : []),
    element("span", [`Added ${timeOf(record)}`, `~${tokens.toLocaleString()} tokens`, record.redaction ? "redacted" : "not redacted", ...(doc.partial ? ["incomplete"] : [])].join(", "), "muted"),
    ...(isOutdated(record) ? [element("span", "Your organisation's redaction rules have changed. Open this record and add it again.", "warn")] : []),
  );
  label.append(box, text);
  const remove = element("button", "Remove", "link") as HTMLButtonElement;
  remove.type = "button";
  remove.ariaLabel = `Remove ${nameOf(record)}`;
  remove.addEventListener("click", () => actions.remove(key));
  item.append(label, remove);
  return item;
}

/** `tokens` is the size of the whole export. */
export function renderList(tokens: number): void {
  const records = state.collection?.records ?? [];
  const chosen = chosenRecords();
  const list = $("collection-list");
  const focused = document.activeElement instanceof HTMLInputElement ? document.activeElement.dataset.key : undefined;
  const scrolled = list.scrollTop;
  list.replaceChildren(...records.map(row));
  list.scrollTop = scrolled;
  if (focused) list.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus();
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

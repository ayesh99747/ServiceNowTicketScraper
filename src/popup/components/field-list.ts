import { matchesSearch } from "../../shared/field-tools.ts";
import { isSelected, type TablePreferences } from "../../shared/preferences.ts";
import type { ExtractedField } from "../../shared/types.ts";
import { $, choice, element } from "../dom.ts";

export interface FieldListState {
  fields: ExtractedField[];
  prefs: TablePreferences;
  pinned: ReadonlySet<string>;
  /** Fields marked sensitive, or null when redaction does not use them. */
  sensitive: ReadonlySet<string> | null;
  /** Values to show in place of the real ones, by name, while redaction is on. */
  masked: ReadonlyMap<string, string> | null;
  /** Those the organisation marked, which the user cannot unmark. */
  locked: ReadonlySet<string>;
}
export interface FieldListActions {
  select(names: string[], selected: boolean): void;
  /** Applies to fields this form lacks as well. */
  selectAll(selected: boolean): void;
  selectPopulated(fields: ExtractedField[]): void;
  togglePin(name: string): void;
  toggleSensitive(name: string): void;
}
type View = "all" | "selected" | "unloaded";

let state: FieldListState | null = null;
let actions: FieldListActions;
let view: View = "all";
let query = "";
let rendered = "";
let shown: ExtractedField[] = [];
let shownFor = "";

const isFiltered = () => view !== "all" || query !== "";
const rowOf = (name: string) => `[data-field="${CSS.escape(name)}"]`;

function toggleButton(className: string, text: string, label: string, pressed: boolean, onClick: () => void): HTMLButtonElement {
  const button = element("button", text, className) as HTMLButtonElement;
  button.type = "button";
  button.setAttribute("aria-pressed", String(pressed));
  button.setAttribute("aria-label", label);
  button.addEventListener("click", onClick);
  return button;
}

function fieldRow(field: ExtractedField, { prefs, pinned, sensitive, masked, locked }: FieldListState): HTMLElement {
  const { name, label } = field;
  const row = choice(label, isSelected(prefs, name), (on) => actions.select([name], on));
  row.dataset.field = name;
  row.title = name;
  const tools = element("span", "", "tools");
  if (sensitive) {
    const marked = sensitive.has(name);
    const mark = toggleButton("mark", marked ? "Sensitive" : "Mark sensitive", `${label}: ${marked ? "sensitive" : "mark sensitive"}`, marked, () => actions.toggleSensitive(name));
    mark.disabled = locked.has(name);
    if (mark.disabled) mark.title = "Set by your organisation";
    tools.append(mark);
  }
  const isPinned = pinned.has(name);
  const pin = toggleButton("pin", isPinned ? "★" : "☆", `Pin ${label}`, isPinned, () => actions.togglePin(name));
  pin.title = isPinned ? "Unpin" : "Pin to the top";
  tools.append(pin);
  row.append(tools, element("span", (masked?.get(name) ?? field.value).replace(/\s+/g, " ").slice(0, 120) || (field.unread ? "Not loaded" : "Empty"), "value"));
  return row;
}

function section(title: string, key: string, fields: ExtractedField[], current: FieldListState): HTMLElement {
  const group = element("fieldset");
  group.dataset.section = key;
  const legend = element("legend");
  legend.append(choice(title, false, (on) => actions.select(fields.map(({ name }) => name), on)));
  group.append(legend, ...fields.map((field) => fieldRow(field, current)));
  return group;
}

/** Finds the control that has the focus again after the list was rebuilt. */
function focusedControl(): string | null {
  const active = document.activeElement;
  const name = active?.closest<HTMLElement>("#fields [data-field]")?.dataset.field;
  if (name !== undefined) return `${rowOf(name)} ${active!.matches(".pin") ? ".pin" : active!.matches(".mark") ? ".mark" : "input"}`;
  const key = active?.closest<HTMLElement>("#fields [data-section]")?.dataset.section;
  return key === undefined ? null : `[data-section="${CSS.escape(key)}"] legend input`;
}

function render(fresh: boolean): void {
  if (!state) return;
  const current = state;
  const { fields, prefs, pinned, sensitive, masked } = current;
  const key = JSON.stringify([fields, [...pinned], sensitive && [...sensitive], masked && [...masked], view, query]);
  // Live updates that change nothing here must not disturb the user.
  if (!fresh && key === rendered) return;
  rendered = key;

  // A field just unticked stays in the "Selected" view, or a mistake would be hard to undo.
  const filter = JSON.stringify([view, query]);
  const staying = new Set(!fresh && filter === shownFor ? shown.map(({ name }) => name) : []);
  shownFor = filter;
  const inView = (field: ExtractedField) =>
    view === "all" || (view === "unloaded" ? !!field.unread : isSelected(prefs, field.name) || staying.has(field.name));
  shown = fields.filter((field) => inView(field) && matchesSearch(field, query));

  const scrolled = $("choices").scrollTop;
  const focused = focusedControl();
  const pins = shown.filter(({ name }) => pinned.has(name));
  const groups = Map.groupBy(shown.filter(({ name }) => !pinned.has(name)), (field) => field.section);
  $("fields").replaceChildren(
    ...(pins.length ? [section("Pinned", "pinned", pins, current)] : []),
    ...[...groups].map(([title, members]) => section(title, `section:${title}`, members, current)),
  );
  $("choices").scrollTop = scrolled;
  if (focused) $("fields").querySelector<HTMLElement>(focused)?.focus({ preventScroll: true });

  const none = $("no-fields");
  none.hidden = shown.length > 0 || !isFiltered();
  none.textContent = query ? "No fields match your search." : view === "selected" ? "No fields are selected." : "Every field on this form has been loaded.";
  $("select-all").textContent = isFiltered() ? "Select shown" : "Select all";
  $("deselect-all").textContent = isFiltered() ? "Deselect shown" : "Deselect all";
  const unloaded = fields.filter((field) => field.unread).length;
  $("view-unloaded").textContent = `Not loaded (${unloaded})`;
  showSelection(prefs);
}

/** `fresh` when the choices were replaced as a whole, for example by a preset. */
export function renderFieldList(next: FieldListState, fresh = false): void {
  state = next;
  render(fresh);
}

export function clearFieldList(): void {
  state = null;
  shown = [];
  rendered = shownFor = "";
  $("fields").replaceChildren();
}

/** Brings the checkboxes in line with the choices, without rebuilding the list under the user's pointer. */
export function showSelection(prefs: TablePreferences): void {
  if (!state) return;
  state = { ...state, prefs };
  for (const group of $("fields").querySelectorAll<HTMLElement>("[data-section]")) {
    const rows = [...group.querySelectorAll<HTMLElement>("[data-field]")];
    let selected = 0;
    for (const row of rows) {
      const on = isSelected(prefs, row.dataset.field!);
      row.querySelector("input")!.checked = on;
      if (on) selected++;
    }
    const whole = group.querySelector<HTMLInputElement>("legend input")!;
    whole.checked = selected === rows.length;
    whole.indeterminate = selected > 0 && selected < rows.length;
  }
}

export function setUpFieldList(given: FieldListActions): void {
  actions = given;
  const search = $<HTMLInputElement>("field-search");
  const show = () => {
    query = search.value.trim();
    view = $<HTMLSelectElement>("field-view").value as View;
    render(false);
    $("choices").scrollTop = 0;
  };
  search.addEventListener("input", show);
  search.addEventListener("keydown", (event) => {
    // Otherwise Escape would close the popup.
    if (event.key !== "Escape" || !search.value) return;
    event.preventDefault();
    search.value = "";
    show();
  });
  $("field-view").addEventListener("change", show);
  const selectShown = (on: boolean) => (isFiltered() ? actions.select(shown.map(({ name }) => name), on) : actions.selectAll(on));
  $("select-all").addEventListener("click", () => selectShown(true));
  $("deselect-all").addEventListener("click", () => selectShown(false));
  $("select-populated").addEventListener("click", () => actions.selectPopulated(shown));
}

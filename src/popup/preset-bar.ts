import { MAX_NAME_LENGTH, nameProblem, type Preset } from "../shared/presets.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface PresetActions {
  /** Null when the user stops using a preset. Their choices stay as they are. */
  choose(id: string | null): void;
  create(name: string): Promise<void>;
  update(): Promise<void>;
  rename(name: string): Promise<void>;
  remove(): Promise<void>;
}
interface State {
  presets: Preset[];
  active: Preset | null;
  edited: boolean;
}
type Mode = "create" | "rename" | "delete";

let state: State = { presets: [], active: null, edited: false };
let mode: Mode | null = null;

export function renderPresets(next: State): void {
  if (next.active?.id !== state.active?.id && mode !== "create") closeForm();
  state = next;
  const { presets, active, edited } = next;
  const select = $<HTMLSelectElement>("preset");
  const options = [new Option(presets.length ? "No preset" : "No presets yet", ""), ...presets.map(({ id, name }) => new Option(id === active?.id && edited ? `Edited: ${name}` : name, id))];
  const key = (list: Iterable<HTMLOptionElement>) => JSON.stringify([...list].map((o) => [o.value, o.text]));
  // Rebuilding would close the list while the user has it open.
  if (key(select.options) !== key(options)) select.replaceChildren(...options);
  select.value = active?.id ?? "";
  select.disabled = !presets.length;
  $("preset-actions").hidden = !active || mode !== null;
  $("preset-update").hidden = $("preset-revert").hidden = !edited;
}

function openForm(next: Mode): void {
  mode = next;
  const input = $<HTMLInputElement>("preset-name");
  input.hidden = next === "delete";
  input.value = next === "rename" ? state.active!.name : "";
  $("preset-problem").textContent = "";
  $("preset-question").textContent =
    next === "create" ? "Save the current choices as" : next === "rename" ? "New name" : `Delete “${state.active!.name}”? Your current choices stay as they are.`;
  $("preset-confirm").textContent = next === "delete" ? "Delete" : next === "rename" ? "Rename" : "Save";
  $("preset-form").hidden = false;
  $("preset-actions").hidden = true;
  if (next === "delete") $("preset-cancel").focus();
  else input.select();
}

function closeForm(): void {
  mode = null;
  $("preset-form").hidden = true;
  $("preset-actions").hidden = !state.active;
}

export function setUpPresets(actions: PresetActions): void {
  const input = $<HTMLInputElement>("preset-name");
  input.maxLength = MAX_NAME_LENGTH;
  $("preset").addEventListener("change", (event) => {
    closeForm();
    actions.choose((event.target as HTMLSelectElement).value || null);
  });
  $("preset-create").addEventListener("click", () => openForm("create"));
  $("preset-rename").addEventListener("click", () => openForm("rename"));
  $("preset-delete").addEventListener("click", () => openForm("delete"));
  $("preset-revert").addEventListener("click", () => {
    actions.choose(state.active!.id);
    $("preset").focus();
  });
  $("preset-update").addEventListener("click", () => void actions.update());

  const cancel = () => {
    closeForm();
    $("preset-create").focus();
  };
  $("preset-cancel").addEventListener("click", cancel);
  input.addEventListener("input", () => ($("preset-problem").textContent = ""));
  $("preset-form").addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault(); // Otherwise it closes the whole popup.
    cancel();
  });
  $("preset-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const current = mode;
    const name = input.value.trim();
    const problem = current === "delete" ? null : nameProblem(name, state.presets, current === "rename" ? state.active?.id : undefined);
    $("preset-problem").textContent = problem ?? "";
    if (problem) return input.focus();
    closeForm();
    if (current === "create") await actions.create(name);
    else if (current === "rename") await actions.rename(name);
    else if (current === "delete") await actions.remove();
    $("preset").focus();
  });
}

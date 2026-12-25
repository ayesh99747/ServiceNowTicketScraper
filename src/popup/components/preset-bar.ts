import { SAVED } from "../../shared/limits.ts";
import { nameProblem, type Preset } from "../../shared/presets.ts";
import { $ } from "../dom.ts";
import { messageOf, showProblem } from "../problems.ts";

/** Those that save reject with a message for the user, and then change nothing. */
export interface PresetActions {
  /** Null when the user stops using a preset, which selects everything again. */
  choose(id: string | null): void;
  create(name: string): Promise<void>;
  update(): Promise<void>;
  rename(name: string): Promise<void>;
  remove(): Promise<void>;
  /** Offers the table's own presets as a file. */
  exportFile(): void;
  /** Resolves to what was done. */
  importFile(text: string): Promise<string>;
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
  const options = [new Option(presets.length ? "No preset" : "No presets yet", ""), ...presets.map(({ id, name, managed }) => new Option(`${id === active?.id && edited ? "Edited: " : ""}${name}${managed ? " (organisation)" : ""}`, id))];
  const key = (list: Iterable<HTMLOptionElement>) => JSON.stringify([...list].map((o) => [o.value, o.text]));
  // Rebuilding would close the list while the user has it open.
  if (key(select.options) !== key(options)) select.replaceChildren(...options);
  select.value = active?.id ?? "";
  select.disabled = !presets.length;
  showActions();
  $("preset-revert").hidden = !edited;
  $("preset-update").hidden = !edited || !!active?.managed;
  $("preset-rename").hidden = $("preset-delete").hidden = !!active?.managed;
  $("preset-export").hidden = presets.every(({ managed }) => managed);
}

/** An organisation's preset has nothing to offer until it is edited. */
function showActions(): void {
  const { active, edited } = state;
  $("preset-actions").hidden = !active || mode !== null || (!!active.managed && !edited);
}

function openForm(next: Mode): void {
  mode = next;
  $("preset-import-form").hidden = true;
  const input = $<HTMLInputElement>("preset-name");
  input.hidden = next === "delete";
  input.value = next === "rename" ? state.active!.name : "";
  $("preset-problem").textContent = "";
  $("preset-question").textContent =
    next === "create" ? "Save the current choices as" : next === "rename" ? "New name" : `Delete “${state.active!.name}”? Everything will be selected again.`;
  $("preset-confirm").textContent = next === "delete" ? "Delete" : next === "rename" ? "Rename" : "Save";
  $("preset-form").hidden = false;
  $("preset-actions").hidden = true;
  if (next === "delete") $("preset-cancel").focus();
  else input.select();
}

function closeForm(): void {
  mode = null;
  $("preset-form").hidden = true;
  showActions();
}

function setUpImport(actions: PresetActions): void {
  const [form, text, file, status] = [$("preset-import-form"), $<HTMLTextAreaElement>("preset-import-text"), $<HTMLInputElement>("preset-import-file"), $("preset-import-status")];
  const close = () => {
    form.hidden = true;
    text.value = file.value = "";
    $("preset-import").focus();
  };
  const run = async (contents: string) => {
    try {
      status.textContent = await actions.importFile(contents);
      close();
    } catch (error) {
      status.textContent = messageOf(error);
    }
  };
  $("preset-export").addEventListener("click", () => actions.exportFile());
  $("preset-import").addEventListener("click", () => {
    if (!form.hidden) return close();
    closeForm();
    status.textContent = "";
    form.hidden = false;
    text.focus();
  });
  $("preset-import-choose").addEventListener("click", () => file.click());
  file.addEventListener("change", async () => {
    const chosen = file.files?.[0];
    if (chosen) await run(await chosen.text());
    file.value = ""; // So that choosing the same file again counts as a change.
  });
  $("preset-import-cancel").addEventListener("click", close);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void run(text.value);
  });
  form.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault(); // Otherwise it closes the whole popup.
    close();
  });
}

export function setUpPresets(actions: PresetActions): void {
  const input = $<HTMLInputElement>("preset-name");
  input.maxLength = SAVED.nameLength;
  setUpImport(actions);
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
  const update = () => actions.update().catch((error) => showProblem("preset", `The preset was not changed. ${messageOf(error)}`));
  $("preset-update").addEventListener("click", update);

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
    const confirm = $<HTMLButtonElement>("preset-confirm");
    confirm.disabled = true; // A second click would save it twice.
    try {
      if (current === "create") await actions.create(name);
      else if (current === "rename") await actions.rename(name);
      else if (current === "delete") await actions.remove();
      closeForm();
      $("preset").focus();
    } catch (error) {
      // Still open, so that nothing has to be typed again.
      $("preset-problem").textContent = messageOf(error);
    } finally {
      confirm.disabled = false;
    }
  });
}

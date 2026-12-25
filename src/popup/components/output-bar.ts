import type { ExportFormat } from "../../shared/export/export.ts";
import { SAVED } from "../../shared/limits.ts";
import { nameProblem } from "../../shared/presets.ts";
import { allPrompts, isBuiltIn, type OutputSettings, type Prompt, textProblem } from "../../shared/export/prompts.ts";
import { $ } from "../dom.ts";

export interface OutputActions {
  change(settings: Partial<OutputSettings>): void;
  /** Adds the prompt, or replaces the one with its id, and uses it. */
  save(prompt: Prompt): void;
  /** Deletes the user's prompt, or brings back the original of a built-in one. */
  remove(id: string): void;
}
interface State {
  settings: OutputSettings;
  saved: Prompt[];
}

const FORMAT_NAMES: Record<ExportFormat, string> = { markdown: "Markdown", text: "text", json: "JSON", timeline: "timeline" };

let state: State = { settings: { format: "markdown", promptId: null, confirmChat: false }, saved: [] };
let confirming = false;

const current = () => allPrompts(state.saved).find(({ id }) => id === state.settings.promptId) ?? null;

export function showOutputSettings(next: State): void {
  state = next;
  const prompt = current();
  $<HTMLSelectElement>("format").value = next.settings.format;
  $("format-note").hidden = next.settings.format !== "timeline";
  const select = $<HTMLSelectElement>("prompt");
  select.replaceChildren(new Option("No prompt", ""), ...allPrompts(next.saved).map(({ id, name, managed }) => new Option(managed ? `${name} (organisation)` : name, id)));
  select.value = prompt?.id ?? "";
  $("prompt-edit").textContent = prompt ? "Edit" : "New";
  $("preview-toggle").textContent = `Preview ${FORMAT_NAMES[next.settings.format]}`;
  $("copy").textContent = `Copy ${FORMAT_NAMES[next.settings.format]}`;
}

function showRemove(prompt: Prompt | null): void {
  const button = $("prompt-remove");
  const changed = !!prompt && !prompt.managed && state.saved.some(({ id }) => id === prompt.id);
  button.hidden = !changed;
  const verb = prompt && isBuiltIn(prompt.id) ? "Reset to original" : "Delete";
  button.textContent = confirming ? `Confirm: ${verb.toLowerCase()}` : verb;
}

function openForm(): void {
  const prompt = current();
  confirming = false;
  $<HTMLInputElement>("prompt-name").value = prompt?.name ?? "";
  $<HTMLTextAreaElement>("prompt-text").value = prompt?.text ?? "";
  $("prompt-problem").textContent = "";
  $("prompt-save-new").hidden = !prompt;
  $("prompt-save").hidden = !!prompt?.managed;
  showRemove(prompt);
  $("prompt-form").hidden = false;
  $(prompt ? "prompt-text" : "prompt-name").focus();
}

function closeForm(): void {
  $("prompt-form").hidden = true;
}

export function setUpOutput(actions: OutputActions): void {
  const name = $<HTMLInputElement>("prompt-name");
  const text = $<HTMLTextAreaElement>("prompt-text");
  name.maxLength = SAVED.nameLength;
  // Not a `maxLength`, which would cut off the end of a pasted prompt without a word.
  text.addEventListener("input", () => {
    $("prompt-problem").textContent = (text.value.trim() && textProblem(text.value)) || "";
  });

  $("format").addEventListener("change", (event) => actions.change({ format: (event.target as HTMLSelectElement).value as ExportFormat }));
  $("prompt").addEventListener("change", (event) => {
    closeForm();
    actions.change({ promptId: (event.target as HTMLSelectElement).value || null });
  });
  $("prompt-edit").addEventListener("click", () => ($("prompt-form").hidden ? openForm() : closeForm()));

  const done = () => {
    closeForm();
    $("prompt-edit").focus();
  };
  const save = (id: string | null) => {
    const problem = nameProblem(name.value, allPrompts(state.saved), id ?? undefined, "prompt") ?? textProblem(text.value);
    $("prompt-problem").textContent = problem ?? "";
    if (problem) return;
    actions.save({ id: id ?? crypto.randomUUID(), name: name.value.trim(), text: text.value.trim() });
    done();
  };
  $("prompt-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const prompt = current();
    save(prompt && !prompt.managed ? prompt.id : null);
  });
  $("prompt-save-new").addEventListener("click", () => save(null));
  $("prompt-remove").addEventListener("click", () => {
    const prompt = current();
    if (!prompt) return;
    if (!confirming) {
      confirming = true;
      return showRemove(prompt);
    }
    actions.remove(prompt.id);
    done();
  });
  $("prompt-cancel").addEventListener("click", done);
  $("prompt-form").addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault(); // Otherwise it closes the whole popup.
    done();
  });
}

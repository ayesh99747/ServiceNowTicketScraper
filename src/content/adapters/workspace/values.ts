import { cleanMultiline, frameBody, isHidden, readText, shadowOf, singleLine, withoutSysIds } from "../../dom.ts";

/** Reads a field from what its components show. `parts` is every element inside the shell. */
type ValueReader = (shell: Element, parts: Element[]) => string | null;

const CONTROL = "input, textarea, select, button, iframe, a[href], [contenteditable='true'], [role='combobox'], [role='switch'], [role='checkbox']";

/** The page adds a field's controls only once it is scrolled near. Until then its value is unknown. */
export function isRendered(parts: Element[]): boolean {
  if (parts.some((el) => el.matches(CONTROL))) return true;
  // Read-only fields can be plain text. A label alone does not count as a value.
  return parts.some((el) => !el.children.length && !shadowOf(el) && !/^(LABEL|LEGEND|STYLE|SLOT)$/.test(el.tagName) && !el.closest("label, legend") && !!singleLine(el.textContent));
}

const isPlaceholder = (text: string) => /^--.*--$/.test(text);

const readEditor: ValueReader = (_shell, parts) => {
  const frame = parts.find((el) => el.tagName === "IFRAME");
  const body = (frame && frameBody(frame)) ?? parts.find((el) => el.matches("[contenteditable='true']"));
  return body ? readText(body) : null;
};

/** Several chosen values, such as a watch list. */
const readPills: ValueReader = (_shell, parts) => {
  const pills = parts.filter((el) => /^now-pill$/i.test(el.tagName));
  return pills.length ? pills.map((el) => singleLine(readText(el)) || singleLine(el.getAttribute("label"))).filter(Boolean).join(", ") : null;
};

const readToggle: ValueReader = (_shell, parts) => {
  const box = parts.find((el) => el.matches("input[type='checkbox']")) as HTMLInputElement | undefined;
  if (box) return box.checked ? "Yes" : "No";
  const toggle = parts.find((el) => el.matches("[role='switch'], [role='checkbox']"));
  return toggle ? (toggle.getAttribute("aria-checked") === "true" ? "Yes" : "No") : null;
};

/** A dropdown's `value` is the stored code, so read the text on its button instead. */
const readDropdown: ValueReader = (_shell, parts) => {
  const native = parts.find((el) => el.tagName === "SELECT") as HTMLSelectElement | undefined;
  const trigger = parts.find((el) => el.matches(".now-select-trigger, button[aria-haspopup='listbox'], button[role='combobox']"));
  if (!native && !trigger) return null;
  const text = singleLine(native ? native.selectedOptions[0]?.textContent : readText(trigger!));
  const rest = readInputs(_shell, parts); // A currency amount next to its currency, or the same text again.
  return [isPlaceholder(text) ? "" : text, rest !== text && rest].filter(Boolean).join(" ");
};

const readInputs: ValueReader = (shell, parts) => {
  const inputs = (parts as (HTMLInputElement | HTMLTextAreaElement)[]).filter(
    (el) => /^(INPUT|TEXTAREA)$/.test(el.tagName) && !/^(hidden|button|submit|reset|image|checkbox|radio|file)$/.test(el.type) && !isHidden(el, shell),
  );
  if (!inputs.length) return null;
  const filled = inputs.map((el) => ({ value: cleanMultiline(el.value), unit: singleLine(el.getAttribute("aria-label")) })).filter(({ value }) => value);
  // Durations are a row of numbers that mean nothing without their units.
  const isDuration = inputs.length > 1 && filled.every(({ value, unit }) => /^\d+$/.test(value) && unit);
  return filled.map(({ value, unit }) => (isDuration ? `${value} ${unit}` : value)).join(" ");
};

const readShownText: ValueReader = (shell) =>
  readText(shell, (el) => /^(LABEL|LEGEND)$/.test(el.tagName) || el.matches("[class*='label'], [class*='tooltip'], [class*='helper'], [role='alert']"));

/** Most specific first; the first reader that recognises the field decides. */
const READERS: ValueReader[] = [readEditor, readPills, readToggle, readDropdown, readInputs, readShownText];

export function readValue(shell: Element, parts: Element[]): string {
  for (const read of READERS) {
    const value = read(shell, parts);
    if (value !== null) return withoutSysIds(value);
  }
  return "";
}

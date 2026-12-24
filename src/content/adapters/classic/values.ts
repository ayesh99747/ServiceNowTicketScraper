import { cleanMultiline, frameBody, htmlToText, isHidden, readText, singleLine } from "../../dom.ts";

export interface FieldContext {
  doc: Document;
  container: Element;
  /** `<table>.<field>`, the stem of every id belonging to the field. */
  key: string;
  type: string;
}

/** Returns the displayed value, "" if the field is empty, or null if this reader does not apply. */
type ValueReader = (field: FieldContext) => string | null;

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const control = (doc: Document, id: string): Control | null => {
  const el = doc.getElementById(id);
  return el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) ? (el as Control) : null;
};
const isSelect = (el: Element): el is HTMLSelectElement => el.tagName === "SELECT";
const inputs = (container: Element, selector: string) =>
  [...container.querySelectorAll(selector)] as HTMLInputElement[];

function selectText(select: HTMLSelectElement): string {
  return [...select.selectedOptions]
    .filter((option) => option.value !== "") // "-- None --"
    .map((option) => singleLine(option.textContent))
    .join(", ");
}

const controlText = (el: Control) => (isSelect(el) ? selectText(el) : cleanMultiline(el.value));

const readCheckbox: ValueReader = ({ doc, container, key }) => {
  const boxes = inputs(container, 'input[type="checkbox"]');
  const box = (control(doc, `ni.${key}`) as HTMLInputElement | null) ?? (boxes.length === 1 ? boxes[0]! : null);
  return box?.type === "checkbox" ? (box.checked ? "Yes" : "No") : null;
};

const readRadio: ValueReader = ({ container }) => {
  const radios = inputs(container, 'input[type="radio"]');
  if (!radios.length) return null;
  const chosen = radios.find((radio) => radio.checked);
  return chosen ? singleLine(chosen.labels?.[0]?.textContent) || chosen.value : "";
};

const readDuration: ValueReader = ({ container }) => {
  const parts = inputs(container, 'input[id*="dur_"]').flatMap((input) => {
    const unit = /dur_(day|hour|min|sec)$/.exec(input.id)?.[1];
    return unit ? [{ unit: { day: "day", hour: "hour", min: "minute", sec: "second" }[unit]!, amount: Number(input.value) }] : [];
  });
  if (!parts.length) return null;
  return parts
    .filter(({ amount }) => amount)
    .map(({ unit, amount }) => `${amount} ${unit}${amount === 1 ? "" : "s"}`)
    .join(" ");
};

/** Watch lists and other multi-reference fields. The select stays current after an edit; the text may not. */
const readList: ValueReader = ({ doc, key }) => {
  const select = control(doc, `select_0${key}`);
  const readOnly = doc.getElementById(`${key}_nonedit`);
  if (!select && !readOnly) return null;
  const names = select && isSelect(select) ? [...select.options].filter((o) => o.value).map((o) => singleLine(o.textContent)) : [];
  return names.filter(Boolean).join(", ") || (readOnly ? singleLine(readText(readOnly)) : "");
};

/** References keep the sys_id in a hidden input and the name in one of these. */
const readReference: ValueReader = ({ doc, key }) => {
  const display = control(doc, `sys_display.${key}`) ?? control(doc, `${key}_label`);
  return display && controlText(display);
};

const readRichText: ValueReader = ({ doc, container, key, type }) => {
  const editor = container.querySelector("iframe");
  const body = editor && frameBody(editor);
  if (body && (body.isContentEditable || body.id === "tinymce" || singleLine(body.textContent))) return readText(body);
  if (!/html|wiki/i.test(type)) return null;
  const source = control(doc, key);
  return source && htmlToText(source.value);
};

/** Plain inputs and dropdowns. Read-only fields show a `sys_readonly.` copy of the value. */
const readControl: ValueReader = ({ doc, key }) => {
  const el = [control(doc, `sys_readonly.${key}`), control(doc, key)].find((c) => c && c.type !== "hidden");
  return el ? controlText(el) : null;
};

/** Field types we do not know: whatever the user can see in the field's cell. */
const readVisible: ValueReader = ({ container }) => {
  const visible = (inputs(container, "input, select, textarea") as Control[]).filter(
    (el) => !/^(hidden|button|submit|reset|image|checkbox|radio|file)$/.test(el.type) && !isHidden(el, container),
  );
  if (visible.length) return visible.map(controlText).filter(Boolean).join(" ");
  const cell = container.querySelector(".form-field, .input_controls") ?? container;
  return readText(cell, (el) => el.matches('label, legend, [id^="label."], .fieldmsg, .fieldmsg-container, .sr-only, .btn, .input-group-btn'));
};

/** Most specific first; the first reader that recognises the field decides. */
const READERS: ValueReader[] = [
  readList,
  readReference,
  readDuration,
  readCheckbox,
  readRadio,
  readRichText,
  readControl,
  readVisible,
];

const SYS_ID_LIST = /^[0-9a-f]{32}(\s*,\s*[0-9a-f]{32})*$/i;

export function readValue(field: FieldContext): string {
  for (const read of READERS) {
    const value = read(field);
    // A bare sys_id is an internal key, not something a person would read.
    if (value !== null) return SYS_ID_LIST.test(value) ? "" : value;
  }
  return "";
}

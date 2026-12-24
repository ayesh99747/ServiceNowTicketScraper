import { singleLine } from "../../dom.ts";

/**
 * The classic form renders each field in a container with the id `element.<table>.<field>`.
 * Everything else about a field hangs off the `<table>.<field>` part, which we call its key.
 */
export const FIELD_CONTAINER = '[id^="element."]';

export interface ClassicRecord {
  doc: Document;
  form: Element;
  table: string;
  tableLabel: string;
  displayValue: string;
  url: string;
  isNew: boolean;
}

const TABLE_NAME = /^[a-z][a-z0-9_]*$/i;

const inputValue = (form: Element, id: string) =>
  (form.querySelector(`input[id="${id}"], input[name="${id}"]`) as HTMLInputElement | null)?.value.trim() ?? "";

function tableOf(form: Element, doc: Document): string | null {
  const candidates = [
    inputValue(form, "sys_target"),
    (form.getAttribute("id") ?? "").replace(/\.do$/, ""),
    (doc.location?.pathname ?? "").replace(/^.*\/|\.do$/g, ""),
  ];
  return candidates.find((name) => TABLE_NAME.test(name)) ?? null;
}

export function humanize(name: string): string {
  const words = name.replace(/^[xu]_/, "").replace(/[._]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function findRecord(doc: Document): ClassicRecord | null {
  // A page can hold other forms, such as related lists. The record form is the one with fields.
  const form = [...doc.querySelectorAll("form")]
    .map((el) => ({ el, fields: el.querySelectorAll(FIELD_CONTAINER).length }))
    .filter(({ fields }) => fields > 0)
    .sort((a, b) => b.fields - a.fields)[0]?.el;
  const table = form && tableOf(form, doc);
  if (!table) return null;

  const title = (part: string) => singleLine(doc.querySelector(`.navbar-title-${part}`)?.textContent);
  const params = new URLSearchParams(doc.location?.search);
  const isNew = inputValue(form, "sys_row") === "-1" || params.get("sys_id") === "-1";
  const id = inputValue(form, "sys_uniqueValue") || params.get("sys_id") || "";

  return {
    doc,
    form,
    table,
    tableLabel: title("caption") || humanize(table),
    displayValue: inputValue(form, "sys_displayValue") || title("display-value"),
    url: !isNew && /^[0-9a-f]{32}$/i.test(id) ? `${doc.location.origin}/${table}.do?sys_id=${id}` : "",
    isNew,
  };
}

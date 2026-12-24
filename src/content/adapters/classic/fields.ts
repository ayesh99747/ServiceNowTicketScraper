import type { ExtractedField } from "../../../shared/types.ts";
import { isHidden, singleLine } from "../../dom.ts";
import { humanize } from "../humanize.ts";
import { FIELD_CONTAINER, type ClassicRecord } from "./record.ts";
import { readValue } from "./values.ts";

const SECTION = ".tabs2_section, [tab_caption], [data-section-id]";

/** Catalog variables shown on requested items and catalog tasks. */
const VARIABLE_KEY = /^(ni\.)?(VE|IO:)[0-9a-f]{32}$/i;

export interface FieldLabel {
  text: string;
  /** Platform field type, such as `reference` or `journal_input`. Empty if not stated. */
  type: string;
}

export function readLabel(doc: Document, key: string, container: Element | null): FieldLabel {
  const holder = doc.getElementById(`label.${key}`);
  const scope = holder ?? container;
  const label =
    scope?.querySelector(".label-text") ??
    [...(scope?.querySelectorAll("label") ?? [])].find((el) => singleLine(el.textContent)) ??
    scope?.querySelector("legend, .sn-tooltip-basic") ??
    holder;
  return {
    text: singleLine(label?.textContent).replace(/^\*\s*|\s*[:*]$/g, ""),
    type: holder?.getAttribute("type") ?? container?.getAttribute("type") ?? "",
  };
}

/** Journal boxes hold an unsent draft. What was actually posted is in the activity stream. */
function isJournal(container: Element, type: string): boolean {
  return type.startsWith("journal") || !!container.querySelector("[data-stream-text-input], .sn-stream-textarea-container");
}

/**
 * Whether the user can get to this section. A section on a tab that is not open counts, since it is
 * part of the form. One whose tab has been taken away by a UI policy or client script does not.
 */
function isSectionAvailable(section: Element, doc: Document): boolean {
  if (!isHidden(section)) return true;
  const tabs = [...doc.querySelectorAll(".tab_header")];
  if (!tabs.some((tab) => !isHidden(tab))) return false;
  const caption = sectionCaption(section);
  const own = tabs.filter((tab) => singleLine((tab.querySelector(".tab_caption_text") ?? tab).textContent) === caption);
  return !own.length || own.some((tab) => !isHidden(tab));
}

function sectionCaption(section: Element | null): string {
  const holder = section?.closest("[tab_caption], [tab_caption_raw]") ?? section?.querySelector("[tab_caption]");
  return singleLine(holder?.getAttribute("tab_caption") ?? holder?.getAttribute("tab_caption_raw"));
}

function hasUnsavedEdit(doc: Document, key: string): boolean {
  const valueOf = (id: string) => (doc.getElementById(id) as HTMLInputElement | null)?.value?.replace(/\r\n?/g, "\n");
  const original = valueOf(`sys_original.${key}`);
  const current = valueOf(key);
  return original !== undefined && current !== undefined && original !== current;
}

export interface ClassicFields {
  fields: ExtractedField[];
  /** Labels of fields whose displayed value has not been saved. */
  unsaved: string[];
  /** Displayed creation time, if the form shows it. */
  createdOn: string;
}

export function extractFields({ doc, form, table, tableLabel }: ClassicRecord): ClassicFields {
  const fields = new Map<string, ExtractedField>();
  const unsaved: string[] = [];

  for (const container of form.querySelectorAll(FIELD_CONTAINER)) {
    const key = container.id.slice("element.".length);
    const name = key.startsWith(`${table}.`) ? key.slice(table.length + 1) : key;
    if (!name || fields.has(name)) continue;

    const label = readLabel(doc, key, container);
    if (isJournal(container, label.type)) continue;
    // Never read secrets, even though the browser would only show dots.
    if (/password/i.test(label.type) || container.querySelector('input[type="password"]')) continue;

    // Fields hidden by a UI policy are still in the page. Leave them out: the user cannot see them.
    const section = container.closest(SECTION);
    if (isHidden(container, section) || (section && !isSectionAvailable(section, doc))) continue;

    const isVariable = VARIABLE_KEY.test(key);
    const value = readValue({ doc, container, key, type: label.type });
    if (!label.text && (isVariable || !value)) continue; // Layout only, such as an annotation.

    const text = label.text || humanize(name);
    fields.set(name, {
      name,
      label: text,
      section: isVariable ? "Variables" : sectionCaption(section) || tableLabel,
      value,
      ...((/html|wiki/i.test(label.type) || container.querySelector("textarea")) && { multiline: true }),
    });
    if (hasUnsavedEdit(doc, key)) unsaved.push(text);
  }

  return { fields: [...fields.values()], unsaved, createdOn: fields.get("sys_created_on")?.value ?? "" };
}

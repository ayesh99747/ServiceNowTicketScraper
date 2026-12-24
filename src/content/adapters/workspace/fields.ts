import type { ExtractedField } from "../../../shared/types.ts";
import { composedParent, deepElements, isHidden, readText, singleLine } from "../../dom.ts";
import { humanize } from "../humanize.ts";
import { isStandardJournal } from "../journals.ts";
import type { WorkspaceRecord } from "./record.ts";
import { isRendered, readValue } from "./values.ts";

const cleanLabel = (text: string | null | undefined) => singleLine(text).replace(/^\*\s*|\s*[:*]$/g, "");

function readLabel(shell: Element, parts: Element[]): string {
  const own = shell.getAttribute("label");
  if (own) return cleanLabel(own);
  const labels = parts.filter((el) => el.tagName === "LABEL" || el.tagName === "LEGEND");
  const labelled = parts.find((el) => /^now-/i.test(el.tagName) && el.getAttribute("label"));
  return (
    labels.map((el) => cleanLabel(readText(el))).find(Boolean) ||
    cleanLabel(labelled?.getAttribute("label")) ||
    cleanLabel(parts.find((el) => /^(INPUT|TEXTAREA)$/.test(el.tagName) && el.getAttribute("aria-label"))?.getAttribute("aria-label"))
  );
}

function sectionOf(shell: Element): Element | null {
  for (let node = composedParent(shell); node; node = composedParent(node)) if (node.matches("section.sn-section")) return node;
  return null;
}

const titleOf = (section: Element | null) => {
  const header = section?.querySelector(".sn-section-header");
  const heading = header?.querySelector("h1, h2, h3, h4, [role='heading']") ?? header;
  // The header can itself be the button that collapses the section, so read it as the root.
  return heading ? singleLine(readText(heading.querySelector("button") ?? heading)) : "";
};

export interface WorkspaceFields {
  fields: ExtractedField[];
  /** Names of password fields. */
  withheld: string[];
  /** Titles of sections the user has folded away, whose fields are left out. */
  collapsed: string[];
}

export function extractFields({ form, shells, table }: WorkspaceRecord): WorkspaceFields {
  const fields = new Map<string, ExtractedField>();
  const withheld: string[] = [];
  const sections = new Map<Element, { shown: number; folded: number }>();

  for (const shell of shells) {
    const name = shell.getAttribute("name")!;
    const type = `${shell.getAttribute("type") ?? ""} ${shell.getAttribute("field-type") ?? ""}`;
    // Journal boxes hold an unsent draft. What was actually posted is in the activity stream.
    if (fields.has(name) || isStandardJournal(name) || /journal/i.test(type)) continue;

    const section = sectionOf(shell);
    const hidden = isHidden(shell, form);
    if (section) {
      const count = sections.get(section) ?? { shown: 0, folded: 0 };
      if (!hidden) count.shown++;
      else if (isHidden(composedParent(shell)!, section)) count.folded++;
      sections.set(section, count);
    }
    if (hidden) continue;

    const parts = [...deepElements(shell)];
    // Never read secrets, even though the browser would only show dots.
    if (/password/i.test(type) || parts.some((el) => el.matches("input[type='password'], now-input-password"))) {
      withheld.push(name);
      continue;
    }

    const rendered = isRendered(parts);
    fields.set(name, {
      name,
      label: readLabel(shell, parts) || humanize(name),
      section: titleOf(section) || humanize(table),
      value: rendered ? readValue(shell, parts) : "",
      ...(!rendered && { unread: true }),
      ...((/html|wiki/i.test(type) || parts.some((el) => el.matches("textarea, iframe, [contenteditable='true']"))) && { multiline: true }),
    });
  }

  const collapsed = [...sections]
    .filter(([section, { shown, folded }]) => !shown && folded && !isHidden(section, form))
    .map(([section]) => titleOf(section))
    .filter(Boolean);
  return { fields: [...fields.values()], withheld, collapsed };
}

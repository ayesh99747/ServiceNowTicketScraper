import { allElements, composedParent, deepElements, isHidden, oncePerScan } from "../../dom.ts";
import { detailsTabFor, type FormTab, onlyDetailsTab } from "./tabs.ts";

/**
 * Workspace pages are nested web components. The parts we rely on:
 *
 *   now-record-form-section-column-layout        the form
 *     section.sn-section > .sn-section-header
 *       .sn-section-form-column > [name]         one shell per field, empty until scrolled near
 *   now-activity-stream-connected                the activity stream
 *     .activities-container > *-tile             one tile per entry, empty until scrolled near
 *       article.sn-as-card
 *   now-activity-stream-compose-connected        where comments and work notes are written
 *
 * Records open in other workspace tabs stay in the page, hidden. Reading one of those would export
 * the wrong record, so everything starts from the form that is on screen. Form and field wrappers vary
 * between versions, so a form is recognised by its fields, and these names only settle ties.
 */
const FORM = /^now-record-form-section(-column-layout|-connected)?$/;
const FIELD_NAME = /^[a-z][a-z0-9_.]*$/i;
/** Field wrappers are named after what they edit: `sn-record-input-connected`, `now-record-date-picker`. */
const FIELD_TAG = /^(sn|now)-record-(?!list|form|common|header|tags|ribbon|page)/;
const SYS_ID = /^[0-9a-f]{32}$/i;

export interface WorkspaceRecord {
  doc: Document;
  form: Element;
  shells: Element[];
  table: string;
  sysId: string;
  isNew: boolean;
  /** As the page gives it. An unsaved record has a stand-in, such as `-1` or `-1_uid_1`. */
  rawId: string;
  /** False if the form was only recognised by its fields. */
  isFamiliar: boolean;
  /** Set when the form is on some other tab than Details, so may be only a summary. */
  formTab: FormTab | null;
  /** Other forms on screen, in which case the largest was chosen. */
  otherForms: Element[];
}

export const tagOf = (el: Element) => el.tagName.toLowerCase();

export function isOnScreen(el: Element): boolean {
  const { width, height } = el.getBoundingClientRect();
  return width > 0 && height > 0 && !isHidden(el);
}

const isShell = (el: Element) =>
  FIELD_NAME.test(el.getAttribute("name") ?? "") && (FIELD_TAG.test(tagOf(el)) || !!el.parentElement?.classList.contains("sn-section-form-column"));

/** Whether anything of `el` takes up space. Wrappers often have no box of their own. */
function takesSpace(el: Element): boolean {
  const hasBox = (part: Element) => part.getBoundingClientRect().width > 0 && part.getBoundingClientRect().height > 0;
  if (hasBox(el)) return true;
  for (const part of deepElements(el)) if (hasBox(part)) return true;
  return false;
}

/** The form around a field: a known form component, else the outermost one that calls itself a form. */
function formAround(shell: Element): Element | null {
  let known: Element | null = null;
  let similar: Element | null = null;
  for (let node = composedParent(shell); node; node = composedParent(node)) {
    if (FORM.test(tagOf(node))) known = node;
    else if (/-form(-|$)/.test(tagOf(node))) similar = node;
  }
  return known ?? similar;
}

/** Every field in the page, by the form it is in. Starts from fields because form wrappers vary more. */
function formsIn(doc: Document): Map<Element, Element[]> {
  const forms = new Map<Element, Element[]>();
  const shells = new Set<Element>();
  for (const el of allElements(doc)) {
    if (!isShell(el)) continue;
    // A field's own controls can carry the same name. Only the outermost counts.
    let outer = composedParent(el);
    while (outer && !shells.has(outer)) outer = composedParent(outer);
    if (outer) continue;
    shells.add(el);
    const form = formAround(el) ?? doc.body;
    forms.set(form, [...(forms.get(form) ?? []), el]);
  }
  return forms;
}

function containsDeep(ancestor: Element, el: Element): boolean {
  for (let node = composedParent(el); node; node = composedParent(node)) if (node === ancestor) return true;
  return false;
}

/**
 * Whether something elsewhere on the page goes with this record. Not if it says it belongs to another
 * one, or is nearer to another form than to this one. When in doubt that leaves it out.
 */
export function belongsTo({ form, otherForms, sysId }: WorkspaceRecord, el: Element): boolean {
  for (let node: Element | null = el; node; node = composedParent(node)) {
    // A file's own component may carry the ID of the file.
    const owner = node.getAttribute("table") === "sys_attachment" ? null : node.getAttribute("sys-id");
    if (owner && SYS_ID.test(owner) && node.getAttribute("table")) {
      if (owner !== sysId) return false;
      break;
    }
  }
  let container = form;
  for (let around = composedParent(form); around && !otherForms.some((other) => other === around || containsDeep(around!, other)); around = composedParent(around)) container = around;
  return container === el || containsDeep(container, el);
}

/** The record a component was configured with, if it or a component around it says so. */
export function identityOf(el: Element): { table: string; sysId: string } | null {
  for (let node: Element | null = el; node; node = composedParent(node)) {
    const table = node.getAttribute("table");
    const sysId = node.getAttribute("sys-id");
    if (table && sysId) return { table, sysId };
  }
  return null;
}

/** True if the address is a workspace record, whether or not its form is showing. */
export const isRecordPage = (doc: Document) => doc.location.pathname.startsWith("/now/") && !!identityFromUrl(doc);

/** `/now/<workspace>/record/<table>/<id>/...`, where a record opened inside another adds `/sub/record/...`. */
function identityFromUrl(doc: Document): { table: string; sysId: string } | null {
  const last = [...(doc.location?.pathname ?? "").matchAll(/\/record\/([a-z][a-z0-9_]*)\/([^/]+)/gi)].at(-1);
  return last ? { table: last[1]!, sysId: last[2]! } : null;
}

const locate = (doc: Document) => oncePerScan(doc, locateNow);

function locateNow(doc: Document): WorkspaceRecord | null {
  const fromUrl = identityFromUrl(doc);
  const forms = [...formsIn(doc)]
    .map(([form, shells]) => ({ form, shells, shown: shells.filter((shell) => !isHidden(shell)).length, identity: identityOf(form) ?? fromUrl }))
    .filter(({ form, shown }) => shown && takesSpace(form));
  const matchesUrl = ({ identity }: (typeof forms)[number]) => Number(!!fromUrl && identity?.sysId === fromUrl.sysId);
  const isKnown = ({ form }: (typeof forms)[number]) => Number(FORM.test(tagOf(form)));
  const best = forms.toSorted((a, b) => matchesUrl(b) - matchesUrl(a) || isKnown(b) - isKnown(a) || b.shown - a.shown)[0];
  if (!best?.identity) return null;

  const { table, sysId } = best.identity;
  return {
    doc,
    form: best.form,
    shells: best.shells,
    table,
    sysId: SYS_ID.test(sysId) ? sysId : "",
    isNew: sysId.startsWith("-1"),
    rawId: sysId,
    isFamiliar: !!isKnown(best),
    formTab: detailsTabFor(doc, best.form, best.shells.filter((shell) => !isHidden(shell))),
    // Fields outside any form are grouped under the page itself, which is not another form.
    otherForms: forms.map(({ form }) => form).filter((form) => form !== best.form && !containsDeep(form, best.form) && !containsDeep(best.form, form)),
  };
}

/** Loose fields on an Overview tab are not a form, so with the real one a tab away they do not count. */
const isSummary = (record: WorkspaceRecord) => !record.isFamiliar && !!record.formTab;

export function findRecord(doc: Document): WorkspaceRecord | null {
  const record = locate(doc);
  return record && !isSummary(record) ? record : null;
}

/** The tab that would show the full form of the record on screen, if another one is open. */
export function unopenedFormTab(doc: Document): HTMLElement | null {
  if (!isRecordPage(doc)) return null;
  const record = locate(doc);
  return (record ? record.formTab : onlyDetailsTab(doc))?.details ?? null;
}

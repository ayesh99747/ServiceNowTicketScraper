import { allElements, composedParent, isHidden, readText, singleLine } from "../../dom.ts";

const TAB = "[role='tab'], .now-tab";
const isSelected = (tab: Element) => tab.getAttribute("aria-selected") === "true" || tab.classList.contains("is-selected");
const titleOf = (tab: Element) => singleLine(readText(tab));

export interface FormTab {
  details: HTMLElement;
  /** Title of the tab that is open instead. */
  openTitle: string;
}
interface Strip {
  el: Element;
  details: HTMLElement;
  selected: Element;
}

/** Names a page may give a tab, which stay the same in every language. */
const NAMING = ["data-itemid", "data-route", "data-id", "name", "id"];
const isNamedDetails = (tab: Element) => NAMING.some((name) => /^(?:record[-_])?details$/i.test(tab.getAttribute(name) ?? ""));

/** Tab strips on screen that have a Details tab and an open tab. Without a name to go by, English only. */
function detailStrips(doc: Document): Strip[] {
  const strips = new Map<Element, Element[]>();
  for (const el of allElements(doc)) {
    if (!el.matches(TAB) || isHidden(el) || !el.getBoundingClientRect().width) continue;
    const strip = el.closest("[role='tablist']") ?? el.parentElement ?? el;
    strips.set(strip, [...(strips.get(strip) ?? []), el]);
  }
  return [...strips].flatMap(([el, tabs]) => {
    const details = (tabs.find(isNamedDetails) ?? tabs.find((tab) => /^details$/i.test(titleOf(tab))));
    const selected = tabs.find(isSelected);
    return details && selected ? [{ el, details: details as HTMLElement, selected }] : [];
  });
}

const isInside = (el: Element, ancestor: Element) => {
  for (let node: Element | null = el; node; node = composedParent(node)) if (node === ancestor) return true;
  return false;
};

/** Left and right edges of whatever takes up space among `els`. */
function span(els: Element[]): [number, number] | null {
  const boxes = els.map((el) => el.getBoundingClientRect()).filter(({ width }) => width > 0);
  return boxes.length ? [Math.min(...boxes.map((b) => b.left)), Math.max(...boxes.map((b) => b.right))] : null;
}

/**
 * Whether `strip` is what switches the panel these fields are in. The page says so if the open tab
 * names its panel. Otherwise a strip comes before its panel and shares its width, unlike the tabs of
 * a side panel. Vertical positions are no help, because the form scrolls and the strip may not.
 */
function governs(strip: Strip, form: Element, shells: Element[], position: Map<Element, number>): boolean {
  const root = strip.selected.getRootNode() as Document | ShadowRoot;
  const panelId = strip.selected.getAttribute("aria-controls");
  const panel = panelId ? root.getElementById(panelId) : null;
  if (panel) return isInside(shells[0]!, panel);
  if (form !== form.ownerDocument.body && isInside(strip.el, form)) return false;
  if (position.get(strip.el)! > position.get(shells[0]!)!) return false;
  const [tabs, fields] = [span([strip.el, strip.selected, strip.details]), span([form === form.ownerDocument.body ? shells[0]! : form, ...shells])];
  return !!tabs && !!fields && tabs[0] < fields[1] && fields[0] < tabs[1];
}

const unopened = (strip: Strip | undefined): FormTab | null =>
  strip && strip.selected !== strip.details ? { details: strip.details, openTitle: titleOf(strip.selected) } : null;

/** The Details tab of the record these fields belong to, if a different tab of that record is open. */
export function detailsTabFor(doc: Document, form: Element, shells: Element[]): FormTab | null {
  const strips = detailStrips(doc);
  if (!strips.length) return null;
  const position = new Map(allElements(doc).map((el, i) => [el, i]));
  // Records can be nested. The last strip before the form is the innermost.
  return unopened(strips.filter((strip) => governs(strip, form, shells, position)).at(-1));
}

/** For a page with no fields at all: its Details tab, provided there is only one it could be. */
export function onlyDetailsTab(doc: Document): FormTab | null {
  const strips = detailStrips(doc);
  return strips.length === 1 ? unopened(strips[0]) : null;
}

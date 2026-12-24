import { deepElements, isHidden, readText, singleLine } from "../../dom.ts";

const TAB = "[role='tab'], .now-tab";
const isSelected = (tab: Element) => tab.getAttribute("aria-selected") === "true" || tab.classList.contains("is-selected");

/**
 * The record's Details tab, if it is showing but another tab is open. The form may not exist until
 * this tab is first opened, and other tabs can have a few fields of their own. English only.
 */
export function unopenedDetailsTab(doc: Document): HTMLElement | null {
  const tabs = [...deepElements(doc)].filter((el) => el.matches(TAB) && !isHidden(el) && el.getBoundingClientRect().width > 0);
  const details = tabs.filter((tab) => /^details$/i.test(singleLine(readText(tab))));
  // With more than one, there is no telling which belongs to the record on screen.
  if (details.length !== 1 || isSelected(details[0]!)) return null;
  const strip = details[0]!.closest("[role='tablist']") ?? details[0]!.getRootNode();
  const otherIsOpen = tabs.some((tab) => (tab.closest("[role='tablist']") ?? tab.getRootNode()) === strip && isSelected(tab));
  return otherIsOpen ? (details[0] as HTMLElement) : null;
}

import { STRUCTURE } from "../shared/limits.ts";
import { deepElements, shadowOf } from "./dom.ts";


/** Component names can embed record ids and paths can hold anything, so keep only their shape. */
const nameOf = (el: Element) => el.localName.replace(/[0-9a-f]{32}/gi, "<id>");
const pathShape = (path: string) =>
  path.split("/").map((part) => (/^(now|nav|ui|sow|cwf|agent|record|sub|params|classic|target|selected-tab-index|\d{1,2}|)$/.test(part) ? part : "*")).join("/");

/** Components and frames, with whatever lies between them left out. */
function childrenOf(root: Element | ShadowRoot): Element[] {
  const found: Element[] = [];
  const own = "localName" in root ? shadowOf(root) : null;
  for (const parent of own ? [own, root] : [root]) {
    for (const child of parent.children) {
      if (child.localName.includes("-") || child.localName === "iframe") found.push(child);
      else found.push(...childrenOf(child));
    }
  }
  return found;
}

function describe(el: Element, depth: number): string[] {
  const { width, height } = el.getBoundingClientRect();
  const display = getComputedStyle(el).display;
  const shadow = shadowOf(el);
  const notes = [
    shadow && !el.shadowRoot && "closed",
    display === "none" ? "hidden" : `${Math.round(width)}x${Math.round(height)}`,
    display === "contents" && "contents",
    ...["name", "table", "sys-id"].filter((name) => el.hasAttribute(name)).map((name) => `has ${name}`),
  ].filter(Boolean);
  const line = `${" ".repeat(depth)}${nameOf(el)} (${notes.join(", ")})`;
  if (display === "none" || depth >= STRUCTURE.depth) return [line];

  const groups: { text: string; count: number }[] = [];
  for (const child of childrenOf(el)) {
    const text = describe(child, depth + 1).join("\n");
    const last = groups.at(-1);
    if (last?.text === text) last.count++;
    else groups.push({ text, count: 1 });
  }
  return [line, ...groups.flatMap(({ text, count }) => (count > 1 ? [`${" ".repeat(depth + 1)}${count} times:`, text] : [text]))];
}

/**
 * How this frame is built, for working out why a record was not found. Holds component names, sizes
 * and whether certain attributes exist. Never text, values, attribute values or ids.
 */
export function describeStructure(doc: Document): string {
  const lines = childrenOf(doc.body ?? doc.documentElement).flatMap((el) => describe(el, 0)).join("\n").split("\n").filter(Boolean);
  const named = [...deepElements(doc)].filter((el) => el.hasAttribute("name") && el.localName.includes("-"));
  const tags = [...new Set(named.map(nameOf))].join(", ") || "none";
  const cut = lines.length > STRUCTURE.lines ? [`(${lines.length - STRUCTURE.lines} more lines left out)`] : [];
  return [`Frame ${pathShape(doc.location.pathname)} ${innerWidth}x${innerHeight}`, `Components with a name: ${tags}`, ...lines.slice(0, STRUCTURE.lines), ...cut].join("\n");
}

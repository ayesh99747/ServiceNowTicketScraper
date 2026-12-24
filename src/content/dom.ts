/**
 * Read-only DOM helpers shared by adapters.
 *
 * Elements may come from another same-origin frame, where `instanceof HTMLElement` is false,
 * so these check `nodeType` and tag names instead.
 */

const BLOCK_TAGS = new Set(
  "ADDRESS ARTICLE ASIDE BLOCKQUOTE DD DIV DL DT FIELDSET FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION TABLE TR UL".split(" "),
);
const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "TEXTAREA", "SELECT", "BUTTON", "IFRAME", "svg"]);

const styleOf = (el: Element) => el.ownerDocument.defaultView?.getComputedStyle(el);

export const singleLine = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

/** True if `el`, or an ancestor below `boundary`, is not displayed. The boundary itself is not checked. */
export function isHidden(el: Element, boundary: Element | null = null): boolean {
  for (let node: Element | null = el; node && node !== boundary; node = node.parentElement) {
    if (styleOf(node)?.display === "none") return true;
  }
  // Visibility is inherited, so it only counts if the boundary is not already hidden itself.
  const hides = (node: Element) => styleOf(node)?.visibility === "hidden";
  return hides(el) && !(boundary && hides(boundary));
}

/**
 * Text of `root` with line breaks where the reader sees them.
 *
 * `innerText` is not usable here: on a form tab that is not open it falls back to `textContent`
 * and loses every line break.
 */
export function readText(root: Element, skip: (el: Element) => boolean = () => false): string {
  let out = "";
  const newline = (count = 1) => {
    out = out.replace(/[ \t]+$/, "");
    if (!out) return;
    const existing = /\n*$/.exec(out)![0].length;
    out += "\n".repeat(Math.max(0, count - existing));
  };

  const visit = (node: Node, preformatted: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? "").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
      if (preformatted) out += text;
      else {
        const collapsed = text.replace(/\s+/g, " ");
        out += /(^|\s)$/.test(out) ? collapsed.trimStart() : collapsed;
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (SKIPPED_TAGS.has(el.tagName)) return;
    if (el !== root && skip(el)) return;
    if (el.tagName === "BR") {
      out = `${out.replace(/[ \t]+$/, "")}\n`;
      return;
    }
    const style = styleOf(el);
    if (el !== root && style?.display === "none") return;

    const block = BLOCK_TAGS.has(el.tagName) || /^(block|flex|grid|list-item|table)$/.test(style?.display ?? "");
    const gap = el.tagName === "P" ? 2 : 1;
    if (block) newline(gap);
    if (el.tagName === "LI") out += "- ";
    const pre = style?.whiteSpace ? /^(pre|break-spaces)/.test(style.whiteSpace) : el.tagName === "PRE";
    for (const child of el.childNodes) visit(child, pre);
    if (block) newline(gap);
    else if (el.tagName === "TD" || el.tagName === "TH") out += " ";
  };

  visit(root, false);
  return cleanMultiline(out);
}

export function cleanMultiline(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Parses into an inert document: scripts do not run and images are not fetched. */
export function htmlToText(html: string): string {
  return readText(new DOMParser().parseFromString(html, "text/html").body);
}

/** Body of a frame, or null if it is still loading or belongs to another origin. */
export function frameBody(frame: Element): HTMLElement | null {
  try {
    return (frame as HTMLIFrameElement).contentDocument?.body ?? null;
  } catch {
    return null;
  }
}

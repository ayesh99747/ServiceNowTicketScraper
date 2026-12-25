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

/** Parent in the rendered tree: through slots, and out of shadow roots to their host. */
export function composedParent(el: Element): Element | null {
  if (el.assignedSlot) return el.assignedSlot;
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  return root.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? ((root as ShadowRoot).host ?? null) : null;
}

/** The shadow root of `el`, even a closed one, which Chrome shows to extensions but not to the page. */
export function shadowOf(el: Element): ShadowRoot | null {
  if (el.shadowRoot) return el.shadowRoot;
  // Only custom elements are worth asking about, and the call rejects anything that is not HTML.
  if (!el.localName.includes("-") || el.namespaceURI !== "http://www.w3.org/1999/xhtml") return null;
  return globalThis.chrome?.dom?.openOrClosedShadowRoot(el as HTMLElement) ?? null;
}

/** What one look at a page found. Valid only while nothing changes the page, so never across an `await`. */
interface Scan {
  doc: Document;
  /** In document order. */
  elements: Element[];
  roots: ShadowRoot[];
  undisplayed: Map<Element, boolean>;
  results: Map<unknown, unknown>;
}
let scan: Scan | null = null;

function scanOf(doc: Document): Scan {
  if (scan?.doc === doc) return scan;
  const roots: ShadowRoot[] = [];
  return { doc, elements: [...deepElements(doc, (root) => roots.push(root))], roots, undisplayed: new Map(), results: new Map() };
}

/** Walks the page once for everything `look` does. It must finish at once and only read. */
export function inOneScan<T>(doc: Document, look: () => T): T {
  const outer = scan;
  scan = scanOf(doc);
  try {
    return look();
  } finally {
    scan = outer;
  }
}

/** Every element in the page, including those inside shadow roots. */
export const allElements = (doc: Document): readonly Element[] => scanOf(doc).elements;
export const allShadowRoots = (doc: Document): readonly ShadowRoot[] => scanOf(doc).roots;

/** The result of `find`, worked out once per scan. */
export function oncePerScan<T>(doc: Document, find: (doc: Document) => T): T {
  if (scan?.doc !== doc) return find(doc);
  if (!scan.results.has(find)) scan.results.set(find, find(doc));
  return scan.results.get(find) as T;
}

/** Every element below `root`, including those inside shadow roots, which selectors cannot reach. */
export function* deepElements(root: Document | ShadowRoot | Element, onShadow?: (root: ShadowRoot) => void): Generator<Element> {
  const own = root.nodeType === Node.ELEMENT_NODE ? shadowOf(root as Element) : null;
  if (own) {
    onShadow?.(own);
    yield* deepElements(own, onShadow);
  }
  for (const el of root.querySelectorAll("*")) {
    yield el;
    const shadow = shadowOf(el);
    if (!shadow) continue;
    onShadow?.(shadow);
    yield* deepElements(shadow, onShadow);
  }
}

function isUndisplayed(el: Element): boolean {
  const known = scan?.undisplayed.get(el);
  if (known !== undefined) return known;
  const result = styleOf(el)?.display === "none";
  scan?.undisplayed.set(el, result);
  return result;
}

/** True if `el`, or an ancestor below `boundary`, is not displayed. The boundary itself is not checked. */
export function isHidden(el: Element, boundary: Element | null = null): boolean {
  for (let node: Element | null = el; node && node !== boundary; node = composedParent(node)) {
    if (isUndisplayed(node)) return true;
  }
  // Visibility is inherited, so it only counts if the boundary is not already hidden itself.
  const hides = (node: Element) => styleOf(node)?.visibility === "hidden";
  return hides(el) && !(boundary && hides(boundary));
}

function renderedChildren(el: Element): Iterable<Node> {
  const shadow = shadowOf(el);
  if (shadow) return shadow.childNodes;
  const slotted = el.tagName === "SLOT" ? (el as HTMLSlotElement).assignedNodes() : [];
  return slotted.length ? slotted : el.childNodes;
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
      const text = (node.textContent ?? "").replace(/\r\n?/g, "\n");
      if (preformatted) out += text.replace(/\u00a0/g, " ");
      else {
        // Non-breaking spaces do not collapse. They are what indents code pasted into a comment.
        const collapsed = text.replace(/[ \t\n\f]+/g, " ");
        out += (/(^|\s)$/.test(out) ? collapsed.replace(/^ /, "") : collapsed).replace(/\u00a0/g, " ");
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (el !== root && SKIPPED_TAGS.has(el.tagName)) return;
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
    for (const child of renderedChildren(el)) visit(child, pre);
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

const SYS_ID_LIST = /^[0-9a-f]{32}(\s*,\s*[0-9a-f]{32})*$/i;

/** Drops a bare sys_id, which is an internal key and not something a person would read. */
export const withoutSysIds = (value: string) => (SYS_ID_LIST.test(value) ? "" : value);

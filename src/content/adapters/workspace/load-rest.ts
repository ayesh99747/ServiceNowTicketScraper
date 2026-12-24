import { composedParent, deepElements, isHidden } from "../../dom.ts";
import { isStandardJournal } from "../journals.ts";
import { cardOf, findStream, tilesIn } from "./activity.ts";
import { findRecord } from "./record.ts";
import { isRendered } from "./values.ts";

const POLL_MS = 50;
const RENDER_TIMEOUT_MS = 1500;
const TOTAL_TIMEOUT_MS = 60_000;
/** Some listed fields never load. Give up on a part of the page after this many in a row. */
const MAX_MISSES = 3;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

function scrollerOf(el: Element): Element | null {
  for (let node = composedParent(el); node; node = composedParent(node)) {
    if (node.scrollHeight > node.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return null;
}

/**
 * Scrolls through the form and the activity stream so that the page loads what it had left out.
 * Changes scroll positions and nothing else, and restores them however it ends.
 */
export async function loadRest(doc: Document, onProgress: () => void, signal: AbortSignal): Promise<void> {
  const deadline = Date.now() + TOTAL_TIMEOUT_MS;
  const original = new Map<Element, number>();

  const walk = async (list: () => Element[], isLoaded: (el: Element) => boolean) => {
    // What was loaded can be dropped again once out of view, so remember what we have dealt with.
    const done = new Set<Element>();
    let misses = 0;
    while (!signal.aborted && Date.now() < deadline && misses < MAX_MISSES) {
      // Report in the same step as marking items done, before anything can be dropped again.
      onProgress();
      const items = list();
      for (const item of items) if (isLoaded(item)) done.add(item);
      const target = items.find((item) => !done.has(item));
      const scroller = target && scrollerOf(target);
      if (!target || !scroller) return;

      if (!original.has(scroller)) original.set(scroller, scroller.scrollTop);
      scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      const giveUp = Date.now() + RENDER_TIMEOUT_MS;
      while (!isLoaded(target) && Date.now() < giveUp && !signal.aborted) await wait(POLL_MS);
      await wait(POLL_MS); // Let the rest of this screenful finish.
      misses = isLoaded(target) ? 0 : misses + 1;
      if (!isLoaded(target)) done.add(target);
    }
  };

  // Look things up again at each step: the page may rebuild them, or the user may switch records.
  const start = findRecord(doc);
  const current = () => {
    const record = findRecord(doc);
    return record && record.table === start?.table && record.sysId === start.sysId ? record : null;
  };
  try {
    await walk(() => {
      const record = current();
      return record?.shells.filter((shell) => !isStandardJournal(shell.getAttribute("name")!) && !isHidden(shell, record.form)) ?? [];
    }, (shell) => isRendered([...deepElements(shell)]));
    await walk(() => {
      const record = current();
      const stream = record && findStream(record);
      return stream ? tilesIn(stream) : [];
    }, (tile) => !!cardOf(tile));
  } finally {
    for (const [scroller, top] of original) scroller.scrollTop = top;
  }
}

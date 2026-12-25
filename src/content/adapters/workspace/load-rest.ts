import { composedParent, deepElements, inOneScan, isHidden } from "../../dom.ts";
import { isStandardJournal } from "../journals.ts";
import type { LoadOutcome } from "../adapter.ts";
import { cardOf, findStream, statedTotal, tilesIn } from "./activity.ts";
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
export async function loadRest(doc: Document, onProgress: () => void, signal: AbortSignal): Promise<LoadOutcome> {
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

  /**
   * Goes through the activity stream a screenful at a time. Unlike fields, entries can be removed
   * from the page once scrolled past, so there is no complete list to work from.
   */
  const pageThrough = async (findNow: () => Element | null): Promise<LoadOutcome> => {
    const givenUp = new Set<Element>();
    let misses = 0;
    let started = false;
    while (!signal.aborted && Date.now() < deadline) {
      const stream = findNow();
      const tiles = stream ? tilesIn(stream) : [];
      const scroller = tiles[0] && scrollerOf(tiles[0]);
      if (!stream || !scroller) {
        onProgress();
        return current() ? "cannot-scroll" : "record-changed";
      }
      if (!original.has(scroller)) original.set(scroller, scroller.scrollTop);
      const scrollTo = (top: number) => scroller.scrollTo({ top, behavior: "instant" });
      if (!started) scrollTo(0);
      started = true;

      await wait(2 * POLL_MS); // Let the page react to the scroll before judging what is missing.
      const pending = () => {
        const view = scroller.getBoundingClientRect();
        return tilesIn(stream).filter((tile) => {
          const box = tile.getBoundingClientRect();
          return box.bottom > view.top && box.top < view.bottom && !cardOf(tile) && !givenUp.has(tile);
        });
      };
      const giveUp = Date.now() + (misses < MAX_MISSES ? RENDER_TIMEOUT_MS : 0);
      while (pending().length && Date.now() < giveUp && !signal.aborted) await wait(POLL_MS);
      const missing = pending();
      misses = missing.length ? misses + 1 : 0;
      for (const tile of missing) givenUp.add(tile);
      if (signal.aborted) return "cancelled";
      if (!current()) return "record-changed";
      onProgress();

      const canScroll = () => scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1;
      // Older entries may be fetched only on reaching the end. Wait if the page says there are more.
      const more = Date.now() + (statedTotal(stream) > tilesIn(stream).length ? RENDER_TIMEOUT_MS : 0);
      while (!canScroll() && Date.now() < more && !signal.aborted) await wait(POLL_MS);
      if (!canScroll()) {
        onProgress();
        return "end";
      }
      scrollTo(scroller.scrollTop + scroller.clientHeight * 0.8);
    }
    return signal.aborted ? "cancelled" : "timed-out";
  };

  // Look things up again at each step: the page may rebuild them, or the user may switch records.
  const start = findRecord(doc);
  const current = () => {
    const record = inOneScan(doc, () => findRecord(doc));
    return record && record.table === start?.table && record.rawId === start.rawId && (!record.isNew || record.form === start.form) ? record : null;
  };
  try {
    await walk(() => {
      const record = current();
      return record?.shells.filter((shell) => !isStandardJournal(shell.getAttribute("name")!) && !isHidden(shell, record.form)) ?? [];
    }, (shell) => isRendered([...deepElements(shell)]));
    return await pageThrough(() =>
      inOneScan(doc, () => {
        const record = current();
        return record && findStream(record);
      }),
    );
  } finally {
    for (const [scroller, top] of original) scroller.scrollTop = top;
  }
}

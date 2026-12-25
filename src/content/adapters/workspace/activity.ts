import type { ActivityEntry, ActivityHistory, ActivityKind } from "../../../shared/types.ts";
import { allElements, deepElements, frameBody, isHidden, readText, singleLine } from "../../dom.ts";
import { hasFile } from "../attachments.ts";
import { JournalLabels } from "../journals.ts";
import { buildHistory } from "./history.ts";
import { identityOf, isOnScreen, tagOf, type WorkspaceRecord } from "./record.ts";

/** Component names do not change with the user's language, unlike the label on the card. */
const TILE_KINDS: Record<string, ActivityKind> = { "email-tile": "email", "audit-tile": "field_change" };

/** The stream on screen, unless it says it belongs to a different record. */
export function findStream({ doc, sysId }: WorkspaceRecord): Element | null {
  for (const el of allElements(doc)) {
    if (tagOf(el) !== "now-activity-stream-connected" || !isOnScreen(el)) continue;
    const owner = identityOf(el)?.sysId;
    if (!owner || !sysId || owner === sysId) return el;
  }
  return null;
}

export function tilesIn(stream: Element): Element[] {
  const container = [...deepElements(stream)].find((el) => el.classList.contains("activities-container"));
  return [...(container?.children ?? [])].filter((el) => /-tile$/.test(tagOf(el)) && !isHidden(el, stream));
}

export function cardOf(tile: Element): Element | null {
  if (tile.matches("article")) return tile;
  for (const el of deepElements(tile)) if (el.tagName === "ARTICLE") return el;
  return null;
}

/** The compose box has a tab for each journal field, giving its name and translated label together. */
function journalLabels({ doc }: WorkspaceRecord): JournalLabels {
  const labels = new JournalLabels();
  for (const el of allElements(doc)) {
    if (tagOf(el) !== "now-activity-stream-compose-connected" || !isOnScreen(el)) continue;
    for (const part of deepElements(el)) {
      const field = part.getAttribute("data-itemid");
      if (field) labels.learn(field, readText(part.querySelector(".now-tab-label") ?? part));
    }
  }
  return labels;
}

function readTimestamp(card: Element): string {
  const time = card.querySelector("time");
  const shown = singleLine(time?.textContent);
  if (/\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/.test(shown)) return shown;
  // "2h ago" says nothing once pasted elsewhere, so prefer the full date if there is one.
  return singleLine(time?.getAttribute("title") || time?.closest("[title]")?.getAttribute("title") || time?.getAttribute("datetime")) || shown;
}

/** A button that shows the rest of a post. Menus and the card's own actions can be collapsed too. */
const isExpander = (button: Element) =>
  /^(show|read|view) more$/i.test(singleLine(button.textContent)) ||
  (button.getAttribute("aria-expanded") === "false" && !button.hasAttribute("aria-haspopup") && !button.closest("header, footer, .sn-as-card-header, [class*='card-actions']"));

function readCard(tile: Element, card: Element, labels: JournalLabels): ActivityEntry {
  const meta = card.querySelector(".sn-as-card-header-bottom .meta");
  const label = meta ? singleLine(readText(meta, (el) => el.tagName === "TIME")).replace(/^[•·|\s]+|[•·|\s]+$/g, "") : "";
  const author = card.querySelector(".title-text");
  const body = card.querySelector(".sn-as-card-body-journal") ?? card;
  const text = [
    readText(body, (el) => el.matches("header, footer, .sn-as-card-header, [class*='card-actions']")),
    // Email bodies are shown in a frame.
    ...[...deepElements(body)].filter((el) => el.tagName === "IFRAME").map((el) => frameBody(el)).map((b) => (b ? readText(b) : "")),
  ].filter(Boolean).join("\n\n");

  const shortened = [...deepElements(card)].some((el) => el.tagName === "BUTTON" && isExpander(el));
  return {
    kind: TILE_KINDS[tagOf(tile)] ?? labels.kindOf(label) ?? "other",
    label: label || "Activity",
    author: author ? singleLine(readText(author)) : "",
    timestamp: readTimestamp(card),
    text,
    changes: [],
    ...(shortened && { shortened }),
    ...(hasFile(deepElements(card)) && { files: true }),
  };
}

/** The sys_id a tile carries, unless it is that of the record. */
function idOf(tile: Element, recordId: string): string {
  const found = ["data-sys-id", "sys-id", "data-id", "data-key", "id"].map((name) => /(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])/i.exec(tile.getAttribute(name) ?? "")?.[0]);
  return found.find((id) => id && id !== recordId) ?? "";
}

/** Whether the list is much taller than the entries in it, which means it is holding space for others. */
function isWindowed(tiles: Element[]): boolean {
  const list = tiles[0]?.parentElement?.getBoundingClientRect();
  if (!list) return false;
  const boxes = tiles.map((tile) => tile.getBoundingClientRect());
  const filled = Math.max(...boxes.map((b) => b.bottom)) - Math.min(...boxes.map((b) => b.top));
  return list.height - filled > 2 * Math.max(...boxes.map((b) => b.height));
}

/** The number of entries the stream says it has, or 0 if it does not say. */
export function statedTotal(stream: Element): number {
  for (const el of deepElements(stream)) {
    if (el.children.length) continue;
    const text = singleLine(el.textContent);
    // In other languages, go by the only number in something that is named as the total.
    const count = /^(\d+) total activit(?:y|ies)\.?$/i.exec(text)?.[1] ?? (/total-(?:count|activit)|activit(?:y|ies)-(?:count|total)/i.test(el.className) ? /^\D*(\d+)\D*$/.exec(text)?.[1] : undefined);
    if (count) return Number(count);
  }
  return 0;
}

export function extractActivity(record: WorkspaceRecord, createdOn: string): ActivityHistory {
  const stream = findStream(record);
  if (!stream) {
    return { present: false, loading: false, unread: 0, entries: [], incomplete: true, warnings: ["No activity stream is showing next to this form, so no comments or work notes were captured."] };
  }
  const labels = journalLabels(record);
  const tiles = tilesIn(stream);
  const ids = tiles.map((tile) => idOf(tile, record.sysId));
  const entries = tiles.flatMap((tile, i) => {
    const card = cardOf(tile);
    // Entries made by one update can share an ID, which then says nothing.
    const id = ids[i] && ids.indexOf(ids[i]) === ids.lastIndexOf(ids[i]) ? ids[i] : "";
    return card ? [{ ...(id && { id }), ...readCard(tile, card, labels) }] : [];
  });
  const parts = [...deepElements(stream)];
  const loading = parts.some((el) => el.matches("now-loader, [aria-busy='true']") && !isHidden(el, stream));
  return buildHistory(entries, { stated: statedTotal(stream), listed: tiles.length, unloaded: tiles.length - entries.length, windowed: isWindowed(tiles) }, loading, createdOn);
}

import { resolveChronology } from "../../../shared/chronology.ts";
import type { ActivityEntry, ActivityHistory, ActivityKind } from "../../../shared/types.ts";
import { deepElements, frameBody, isHidden, readText, singleLine } from "../../dom.ts";
import { creationGapWarning, entryLimitWarning, plural, UNCERTAIN_ORDER } from "../history.ts";
import { JournalLabels } from "../journals.ts";
import { identityOf, isOnScreen, tagOf, type WorkspaceRecord } from "./record.ts";

/** Component names do not change with the user's language, unlike the label on the card. */
const TILE_KINDS: Record<string, ActivityKind> = { "email-tile": "email", "audit-tile": "field_change" };

/** The stream on screen, unless it says it belongs to a different record. */
export function findStream({ doc, sysId }: WorkspaceRecord): Element | null {
  for (const el of deepElements(doc)) {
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
  for (const el of deepElements(doc)) {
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

  return {
    kind: TILE_KINDS[tagOf(tile)] ?? labels.kindOf(label) ?? "other",
    label: label || "Activity",
    author: author ? singleLine(readText(author)) : "",
    timestamp: readTimestamp(card),
    text,
    changes: [],
  };
}

export function extractActivity(record: WorkspaceRecord, createdOn: string): ActivityHistory {
  const stream = findStream(record);
  if (!stream) {
    return { present: false, loading: false, unread: 0, entries: [], warnings: ["No activity stream is showing next to this form, so no comments or work notes were captured."] };
  }
  const labels = journalLabels(record);
  const tiles = tilesIn(stream);
  const loaded = tiles.flatMap((tile) => {
    const card = cardOf(tile);
    return card ? [{ card, entry: readCard(tile, card, labels) }] : [];
  });
  const chronology = resolveChronology(loaded.map(({ entry }) => entry.timestamp));
  const entries = chronology.order.map((i) => loaded[i]!.entry);

  const parts = [...deepElements(stream)];
  const stated = parts
    .filter((el) => !el.children.length)
    .map((el) => /^(\d+) total activit(?:y|ies)\.?$/i.exec(singleLine(el.textContent))?.[1])
    .find(Boolean);
  const total = Math.max(tiles.length, Number(stated ?? 0));
  const unread = total - loaded.length;
  const loading = parts.some((el) => el.matches("now-loader, [aria-busy='true']") && !isHidden(el, stream));

  const warnings: string[] = [];
  if (loading) warnings.push("The activity stream is still loading.");
  if (unread) warnings.push(`${loaded.length} of ${plural(total, "activity entry", "activity entries")} loaded. The rest are missing from this export.`);
  const shortened = loaded.filter(({ card }) => [...deepElements(card)].some((el) => el.tagName === "BUTTON" && /^(show|read|view) more$/i.test(singleLine(el.textContent)))).length;
  if (shortened) warnings.push(`${plural(shortened, "entry is", "entries are")} shortened on the page. Expand all posts there to be sure of the full text.`);
  warnings.push(...entryLimitWarning(total));
  if (!unread) warnings.push(...creationGapWarning(entries[0]?.timestamp ?? "", createdOn, chronology.format));
  if (!chronology.certain) warnings.push(UNCERTAIN_ORDER);
  return { present: true, loading, unread, entries, warnings };
}

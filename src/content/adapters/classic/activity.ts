import { resolveChronology } from "../../../shared/chronology.ts";
import type { ActivityEntry, ActivityHistory, ActivityKind, FieldChange } from "../../../shared/types.ts";
import { frameBody, isHidden, readText, singleLine } from "../../dom.ts";
import { completenessWarnings } from "./completeness.ts";
import { readLabel } from "./fields.ts";
import { FIELD_CONTAINER, type ClassicRecord } from "./record.ts";

/** `.h-card` is also used by task boards, so cards only count inside one of these. */
const STREAM = "#sn_form_inline_stream_entries, .activities-form";
const CARD = ".h-card";
const EMAIL_LINK = '.stream-action[action-type="show-email"]';
const EMAIL_FRAME = "iframe.activity-stream-email-iframe";

/** Names of the platform's own two journal fields, which every task table inherits. */
const JOURNAL_KINDS: Record<string, ActivityKind> = { comments: "comment", work_notes: "work_note" };

/** "Work notes (Internal Only)" on the form is plain "Work notes" on a card. */
const normalizeLabel = (label: string) => singleLine(label.replace(/\([^)]*\)/g, "")).toLowerCase();

/**
 * Cards say what they are only through a translated, renamable label. The form gives the same label
 * next to the field's real name, so learn the mapping from there and use English as the fallback.
 */
function journalLabels({ doc, form }: ClassicRecord): Map<string, ActivityKind> {
  const labels = new Map<string, ActivityKind>([
    ["additional comments", "comment"],
    ["work notes", "work_note"],
  ]);
  for (const container of form.querySelectorAll(FIELD_CONTAINER)) {
    const key = container.id.slice("element.".length);
    const kind = JOURNAL_KINDS[key.slice(key.lastIndexOf(".") + 1)];
    if (kind) labels.set(normalizeLabel(readLabel(doc, key, container).text), kind);
  }
  for (const input of doc.querySelectorAll("textarea[id^='activity-stream'], [data-stream-text-input]")) {
    const field = input.getAttribute("data-stream-text-input") ?? /^activity-stream-(.+)-textarea$/.exec(input.id)?.[1];
    const kind = field && JOURNAL_KINDS[field];
    const label = input.getAttribute("aria-label") ?? (input as HTMLTextAreaElement).labels?.[0]?.textContent;
    if (kind && label) labels.set(normalizeLabel(label), kind);
  }
  labels.delete("");
  return labels;
}

function readTimestamp(card: Element): string {
  const calendar = singleLine(card.querySelector(".date-calendar")?.textContent);
  if (calendar) return calendar;
  const relative = card.querySelector(".date-timeago, time, sn-time-ago");
  const holder = relative?.closest("[title], [data-original-title]") ?? relative?.querySelector("[title]");
  return singleLine(holder?.getAttribute("title") || holder?.getAttribute("data-original-title") || relative?.textContent);
}

function readChanges(card: Element): FieldChange[] {
  return [...card.querySelectorAll(".sn-widget-list li")].flatMap((row) => {
    const [field, ...rest] = [...row.querySelectorAll(".sn-widget-list-table-cell")].map((cell) => singleLine(readText(cell)));
    return field ? [{ field: field.replace(/:$/, ""), change: rest.filter(Boolean).join(" ") }] : [];
  });
}

const isCardChrome = (el: Element) =>
  el.matches(".sn-card-component_meta, .sn-card-component-createdby, .sn-card-component-time, .sn-card-component_accent-bar, .stream-action");

function readCard(card: Element, labels: Map<string, ActivityKind>): ActivityEntry {
  const label =
    [...card.querySelectorAll(".sn-card-component-time > span")]
      .map((el) => singleLine(el.textContent))
      .find((text) => /\p{L}/u.test(text)) ?? "";
  const changes = readChanges(card);
  const emailFrame = card.querySelector(EMAIL_FRAME);
  const emailBody = emailFrame && frameBody(emailFrame);
  const isEmail = !!emailFrame || !!card.querySelector(EMAIL_LINK);

  const texts = [...card.querySelectorAll(".sn-widget-textblock-body")].map((el) => readText(el));
  if (emailBody) texts.push(readText(emailBody));
  let text = texts.filter(Boolean).join("\n\n");
  if (!text && !changes.length) text = readText(card, isCardChrome);

  const kind = labels.get(normalizeLabel(label)) ?? (isEmail ? "email" : changes.length ? "field_change" : "other");
  return {
    kind,
    label: label || "Activity",
    author: singleLine(card.querySelector(".sn-card-component-createdby")?.textContent),
    timestamp: readTimestamp(card),
    text,
    changes,
  };
}

export function extractActivity(record: ClassicRecord, createdOn: string): ActivityHistory {
  const stream = record.doc.querySelector(STREAM);
  if (!stream) {
    return { present: false, loading: false, entries: [], warnings: ["This form does not show an activity stream, so no comments or work notes were captured."] };
  }

  const labels = journalLabels(record);
  const cards = [...stream.querySelectorAll(CARD)].filter((card) => !card.parentElement?.closest(CARD));
  const shown = cards.filter((card) => !isHidden(card, stream));
  const displayed = shown.map((card) => readCard(card, labels));

  const chronology = resolveChronology(displayed.map((entry) => entry.timestamp));
  const entries = chronology.order.map((i) => displayed[i]!);
  const collapsedEmails = shown.filter((card) => card.querySelector(EMAIL_LINK) && !card.querySelector(EMAIL_FRAME)).length;

  const { loading, warnings } = completenessWarnings({
    stream,
    totalCards: cards.length,
    hiddenCards: cards.length - shown.length,
    collapsedEmails,
    oldest: entries[0]?.timestamp ?? "",
    createdOn,
    format: chronology.format,
  });
  if (!chronology.certain) {
    warnings.push("The dates could not be read with certainty, so entries are ordered on the assumption that the page lists the newest first.");
  }
  return { present: true, loading, entries, warnings };
}

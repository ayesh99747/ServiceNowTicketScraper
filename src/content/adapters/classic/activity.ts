import { resolveChronology } from "../../../shared/activity/chronology.ts";
import type { ActivityEntry, ActivityHistory, FieldChange } from "../../../shared/types.ts";
import { frameBody, isHidden, readText, singleLine } from "../../dom.ts";
import { hasFile } from "../attachments.ts";
import { isStandardJournal, JournalLabels } from "../journals.ts";
import { UNCERTAIN_ORDER } from "../history.ts";
import { completenessWarnings } from "./completeness.ts";
import { readLabel } from "./fields.ts";
import { FIELD_CONTAINER, type ClassicRecord } from "./record.ts";

/** `.h-card` is also used by task boards, so cards only count inside one of these. */
const STREAM = "#sn_form_inline_stream_entries, .activities-form";
const CARD = ".h-card";
const EMAIL_LINK = '.stream-action[action-type="show-email"]';
const EMAIL_FRAME = "iframe.activity-stream-email-iframe";

function journalLabels({ doc, form }: ClassicRecord): JournalLabels {
  const labels = new JournalLabels();
  for (const container of form.querySelectorAll(FIELD_CONTAINER)) {
    const key = container.id.slice("element.".length);
    const name = key.slice(key.lastIndexOf(".") + 1);
    if (isStandardJournal(name)) labels.learn(name, readLabel(doc, key, container).text);
  }
  for (const input of doc.querySelectorAll("textarea[id^='activity-stream'], [data-stream-text-input]")) {
    const field = input.getAttribute("data-stream-text-input") ?? /^activity-stream-(.+)-textarea$/.exec(input.id)?.[1];
    const label = input.getAttribute("aria-label") ?? (input as HTMLTextAreaElement).labels?.[0]?.textContent;
    if (field && label) labels.learn(field, label);
  }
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

function readCard(card: Element, labels: JournalLabels): ActivityEntry {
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

  const kind = labels.kindOf(label) ?? (isEmail ? "email" : changes.length ? "field_change" : "other");
  return {
    kind,
    label: label || "Activity",
    author: singleLine(card.querySelector(".sn-card-component-createdby")?.textContent),
    timestamp: readTimestamp(card),
    text,
    changes,
    ...(hasFile(card.querySelectorAll("a, img")) && { files: true }),
  };
}

export function extractActivity(record: ClassicRecord, createdOn: string): ActivityHistory {
  const stream = record.doc.querySelector(STREAM);
  if (!stream) {
    return { present: false, loading: false, unread: 0, entries: [], incomplete: true, warnings: ["This form does not show an activity stream, so no comments or work notes were captured."] };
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
  const incomplete = warnings.length > 0;
  if (!chronology.certain) warnings.push(UNCERTAIN_ORDER);
  return { present: true, loading, unread: 0, entries, warnings, incomplete };
}

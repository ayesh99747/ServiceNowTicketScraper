import type { ExportDocument } from "../shared/export.ts";
import type { ActivityKind, RecordSnapshot } from "../shared/types.ts";

/** What an export holds, for the user to take in at a glance before it goes to a chat. */
export interface ExportSummary {
  title: string;
  counts: { count: number; of: string }[];
  /** What is in order, and what deserves a second look. */
  checks: { text: string; isFine: boolean }[];
  tokens: number;
}

const KINDS: [ActivityKind, one: string, many: string][] = [
  ["comment", "customer-facing comment", "customer-facing comments"],
  ["work_note", "internal work note", "internal work notes"],
  ["email", "email", "emails"],
  ["field_change", "field change", "field changes"],
  ["other", "other activity entry", "other activity entries"],
];

export interface Described {
  doc: ExportDocument;
  /** The record as it may be shown, so with placeholders while redaction is on. */
  record: RecordSnapshot;
  /** Null while redaction is off. */
  redaction: { replaced: number; leftIn: number; looksForAll: boolean } | null;
  tokens: number;
}

export function summarize({ doc, record, redaction, tokens }: Described): ExportSummary {
  const number = (count: number, one: string, many = `${one}s`) => ({ count, of: count === 1 ? one : many });
  const counts = [
    number(doc.fields.length, "field"),
    ...KINDS.map(([kind, one, many]) => number(doc.entries.filter((entry) => entry.kind === kind).length, one, many)).filter(({ count }) => count),
    ...(doc.attachments.length ? [number(doc.attachments.length, "attachment name")] : []),
  ];

  const checks: ExportSummary["checks"] = [];
  const fine = (text: string) => checks.push({ text, isFine: true });
  const warn = (text: string) => checks.push({ text, isFine: false });
  if (!redaction) warn("Redaction is off");
  else {
    const { replaced, leftIn, looksForAll } = redaction;
    // Finding nothing is no proof that there is nothing, so it gets no tick of its own.
    fine(replaced ? "Redaction enabled" : "Redaction enabled, but it found nothing to replace");
    if (replaced) fine(`${replaced} sensitive ${replaced === 1 ? "value" : "values"} replaced`);
    if (leftIn) warn(`${leftIn} sensitive ${leftIn === 1 ? "value" : "values"} left in`);
    if (!looksForAll) warn("Redaction is not looking for everything it can");
  }
  if (doc.since) fine({ changes: "Only what changed since the last export", activity: "Only new activity", fields: "Only updated fields" }[doc.since.scope]);
  if (doc.privacy) fine("Privacy mode on");
  if (doc.entries.some(({ kind }) => kind === "work_note")) warn("Internal work notes included");
  if (record.incomplete) warn("Record incomplete");
  const unread = doc.fields.filter((field) => field.unread).length;
  if (unread) warn(`${unread} ${unread === 1 ? "field" : "fields"} not loaded`);
  if (doc.wantsActivity && (record.activity.incomplete || doc.activityCounts?.notLoaded || doc.activityCounts?.more)) warn("Activity history incomplete");

  return { title: [record.tableLabel, record.displayValue].filter(Boolean).join(" "), counts, checks, tokens };
}

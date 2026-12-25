import type { Collected } from "../../shared/collection/collection.ts";
import type { ExportDocument } from "../../shared/export/export.ts";
import type { ActivityKind, RecordSnapshot } from "../../shared/types.ts";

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

const number = (count: number, one: string, many = `${one}s`) => ({ count, of: count === 1 ? one : many });

function countsOf(docs: Pick<ExportDocument, "fields" | "entries" | "attachments">[]): ExportSummary["counts"] {
  const files = docs.reduce((sum, { attachments }) => sum + attachments.length, 0);
  return [
    number(docs.reduce((sum, { fields }) => sum + fields.length, 0), "field"),
    ...KINDS.map(([kind, one, many]) => number(docs.reduce((sum, { entries }) => sum + entries.filter((entry) => entry.kind === kind).length, 0), one, many)).filter(({ count }) => count),
    ...(files ? [number(files, "attachment name")] : []),
  ].filter(({ count }) => count);
}

export function summarize({ doc, record, redaction, tokens }: Described): ExportSummary {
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
  const { notLoaded = 0, more = false } = doc.activityCounts ?? {};
  if (notLoaded && !more) warn(`${notLoaded} activity ${notLoaded === 1 ? "entry" : "entries"} not loaded`);
  else if (doc.wantsActivity && (record.activity.incomplete || more)) warn("Activity history incomplete");

  return { title: [record.tableLabel, record.displayValue].filter(Boolean).join(" "), counts: countsOf([doc]), checks, tokens };
}

/** What an export of changes only would hold. Empty if there are none. */
export const summarizeChanges = ({ fields, entries, attachments }: Pick<ExportDocument, "fields" | "entries" | "attachments">): string[] =>
  countsOf([{ fields, entries, attachments }]).filter(({ count }) => count).map(({ count, of }) => (of.startsWith("field") && !of.startsWith("field change") ? `~ ${count} ${of} new or changed` : `+ ${count} ${of}`));

/** Says for how many records something holds, since one that differs is easily missed among the others. */
export function summarizeCollection(records: Pick<Collected, "doc" | "redaction">[], tokens: number): ExportSummary {
  const checks: ExportSummary["checks"] = [];
  const all = records.length;
  const say = (count: number, text: string, isFine = false) => count && checks.push({ text: count === all ? text : `${text}, in ${count} of ${all} records`, isFine });
  const redactions = records.map(({ redaction }) => redaction);
  const sum = (of: "replaced" | "leftIn") => redactions.reduce((total, redaction) => total + (redaction?.[of] ?? 0), 0);
  const [replaced, leftIn] = [sum("replaced"), sum("leftIn")];
  say(redactions.filter((redaction) => !redaction).length, "Redaction is off");
  say(redactions.filter(Boolean).length, "Redaction enabled", true);
  if (replaced) checks.push({ text: `${replaced} sensitive ${replaced === 1 ? "value" : "values"} replaced`, isFine: true });
  if (leftIn) checks.push({ text: `${leftIn} sensitive ${leftIn === 1 ? "value" : "values"} left in`, isFine: false });
  say(redactions.filter((redaction) => redaction && !redaction.looksForAll).length, "Redaction is not looking for everything it can");
  const priv = records.filter(({ doc }) => doc.privacy).length;
  if (priv && priv < all) say(all - priv, "Privacy mode is off");
  say(priv, "Privacy mode on", true);
  say(records.filter(({ doc }) => doc.entries.some(({ kind }) => kind === "work_note")).length, "Internal work notes included");
  say(records.filter(({ doc }) => doc.partial || doc.activityCounts?.more).length, "Record incomplete");
  const names = records.map(({ doc }) => doc.title);
  return { title: `${all} ${all === 1 ? "record" : "records"}: ${names.join(", ")}`, counts: countsOf(records.map(({ doc }) => doc)), checks, tokens };
}

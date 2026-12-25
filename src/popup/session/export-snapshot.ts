import { type Selection, selectEntries } from "../../shared/activity/activity-filter.ts";
import type { PasteFacts } from "../../shared/policy/ai-policy.ts";
import { CHATS } from "../../shared/chats.ts";
import { type Collected, type Collection, renderCollection } from "../../shared/collection/collection.ts";
import { isCopyable } from "../../shared/policy/copy-policy.ts";
import { buildExport, type ExportDocument, type ExportFormat } from "../../shared/export/export.ts";
import { findingsIn } from "../../shared/privacy/findings.ts";
import { renderJson } from "../../shared/export/json.ts";
import { type Changes, changesSince, type LastExport, remember, type Scope } from "../../shared/export/last-export.ts";
import { renderMarkdown } from "../../shared/export/markdown.ts";
import { renderText } from "../../shared/export/plain-text.ts";
import { type Redacted, withPolicy } from "../../shared/privacy/redact.ts";
import { buildTimeline, forTimeline, renderTimeline, type Timeline, timeProblem } from "../../shared/export/timeline.ts";
import { estimateTokens } from "../../shared/export/tokens.ts";
import type { ActivityEntry } from "../../shared/types.ts";
import { type ExportSummary, summarize, summarizeChanges, summarizeCollection } from "./export-summary.ts";
import type { RecordSession } from "./record-session.ts";

/**
 * One export as it was written, with everything that has to be known to use it: where it is from, the
 * rules it was made under and what it holds. The preview, the summary, copying, the chats and what is
 * remembered of it all go by the same one, and it never changes. So whatever happens on the page while
 * something waits, what leaves is what was shown, and it counts for the record it is of.
 */
export interface ExportSnapshot {
  readonly text: string;
  readonly format: ExportFormat;
  readonly tokens: number;
  readonly takenAt: Date;
  /** The tab it was taken from. */
  readonly tabId: number | null;
  /** The record it is of, as `RecordSession.recordId`. Null for a collection. */
  readonly recordId: string | null;
  /** All of it, or only what was not exported before. */
  readonly scope: Scope;
  /** The organisation's rules for redaction that it was written under. It must not be used under others. */
  readonly rules: string;
  /** Whether every table in it may be copied. */
  readonly mayCopy: boolean;
  /** What the rules for chats go by. */
  readonly facts: Readonly<Omit<PasteFacts, "reviewed">>;
  readonly summary: ExportSummary;
  /** As they were exported. */
  readonly workNotes: readonly ActivityEntry[];
  /** Something about a chat that the user has to know before opening one. */
  readonly warning: string | null;
  /** What to keep once it was used, to tell later what is new. Null if it does not count as an export of a record. */
  remember(): LastExport | null;
}

/** What is new since the last export, and how many tokens it takes less than the entire record. */
export interface News {
  lines: string[];
  saved: number;
}

/** Of the record on screen, with what the popup says about it. */
export interface RecordExport extends ExportSnapshot {
  readonly recordId: string;
  readonly doc: ExportDocument;
  readonly redacted: Redacted;
  readonly redaction: { replaced: number; leftIn: number; looksForAll: boolean } | null;
  /** The values it holds or replaces. */
  readonly findings: ReturnType<typeof findingsIn>;
  readonly selection: Selection;
  /** What it was compared with, if there is anything. */
  readonly last: LastExport | null;
  readonly news: News | null;
}

/** What is the same for every record. */
export interface Wanted {
  format: ExportFormat;
  /** The text of the prompt. */
  prompt: string;
  /** Tables whose records may not be copied. */
  uncopyable: string[];
  now: Date;
}

const boundary = crypto.randomUUID().slice(0, 8);
const RENDERERS: Record<ExportFormat, typeof renderMarkdown> = { markdown: renderMarkdown, text: renderText, json: renderJson, timeline: renderTimeline };

export const timeOf = (at: number) => {
  const date = new Date(at);
  const isToday = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(undefined, isToday ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" });
};
/** When it was, and where it went. */
export function describeLast({ at, to }: LastExport): string {
  const chat = CHATS.find(({ id }) => id === to);
  return `${timeOf(at)}${chat ? `, pasted into ${chat.name}` : to ? ", copied" : ""}`;
}

/** For a timeline, with what keeps it from telling the time. */
function withTimes(summary: ExportSummary, timeline: Timeline | null): ExportSummary {
  const problem = timeline && timeProblem(timeline);
  return problem ? { ...summary, checks: [{ text: problem, isFine: false }, ...summary.checks] } : summary;
}
const workNotesIn = (docs: Pick<ExportDocument, "entries">[]) => docs.flatMap(({ entries }) => entries.filter(({ kind }) => kind === "work_note"));
const mayCopyAll = (tables: string[], { uncopyable }: Wanted) => tables.every((table) => isCopyable(table, uncopyable));

/** Null without a record, and while its settings are being read. Changes nothing. */
export function takeRecord(session: RecordSession, wanted: Wanted): RecordExport | null {
  const { current, narrowing, recordId, tabId, latest } = session;
  if (!current) return null;
  const { record, prefs, policy } = current;
  const { format, prompt, now } = wanted;
  const redacted = session.redacted(current);
  const { enabled, kinds } = withPolicy(current.redaction, policy);
  // Redaction keeps the entries in their places, so what is chosen on the original holds for the copy.
  const selection = selectEntries(record, prefs, narrowing, now);
  const isTimeline = format === "timeline";
  // A timeline is always of the whole time. It lacks most of the record, so it is no export to compare with either.
  const { scope, last } = isTimeline ? { scope: "all" as const, last: null } : session;
  const changes = scope === "all" || !last ? null : changesSince(last, scope, record, prefs);
  const shape = (doc: ExportDocument) => (isTimeline ? forTimeline(doc) : doc);
  const build = (replaced: number, only: Changes | null = changes) => shape(buildExport(redacted.record, prefs, { now, changes: only, boundary, selection, lookalikes: redacted.lookalikes, redacted: enabled ? replaced : null }));
  const draft = build(0);
  // Depends on nothing that is only known later.
  const timeline = isTimeline ? buildTimeline([draft], now) : null;
  const render = timeline ? (of: ExportDocument, task?: string) => renderTimeline(of, task, timeline) : RENDERERS[format];
  // Writing takes the longest for a large record, so what can be used again is.
  let written: string | undefined;
  const writeDraft = () => (written ??= render(draft));
  // The count goes into the export, and is only known once it has been written.
  const findings = redacted.findings.length ? findingsIn(writeDraft(), draft, redacted.findings) : [];
  const replaced = findings.filter(({ finding }) => !finding.kept).length;
  const doc = replaced ? build(replaced) : draft;
  const text = doc === draft && !prompt.trim() ? writeDraft() : render(doc, prompt);
  const tokens = estimateTokens(text);
  const looksForAll = Object.values(kinds).every(Boolean);
  const redaction = enabled ? { replaced, leftIn: findings.length - replaced, looksForAll } : null;
  const workNotes = workNotesIn([doc]);
  let news: News | null = null;
  if (last) {
    const delta = scope === "changes" ? draft : build(0, changesSince(last, "changes", record, prefs));
    news = { lines: summarizeChanges(delta), saved: estimateTokens(changes ? render(build(0, null)) : writeDraft()) - estimateTokens(delta === draft ? writeDraft() : render(delta)) };
  }
  return Object.freeze({
    text, format, tokens, takenAt: now, tabId, recordId, scope, workNotes, doc, redacted, redaction, findings, selection, last, news,
    rules: policy.rules,
    mayCopy: mayCopyAll([record.table], wanted),
    facts: { tables: [record.table], redacted: enabled && looksForAll, privacy: prefs.privacy, workNotes: workNotes.length },
    summary: withTimes(summarize({ doc, record: redacted.record, redaction, tokens }), timeline),
    // The chat it opens is always a new one, even with the same company.
    warning: changes && last ? `This opens a new conversation, which does not have the earlier export (${describeLast(last)}). To go on in the one that has it, copy this and paste it there` : null,
    // Later, because it goes through the whole record, and most exports are only looked at.
    remember: () => (isTimeline ? null : remember({ record, identity: recordId, prefs, selection, scope, findings: findings.map(({ finding }) => finding), at: now }, latest)),
  });
}

/** Of the selected records, all of which must have been redacted under `rules`. Null without any. */
export function takeCollection(records: Collected[], collection: Pick<Collection, "relationship" | "primary">, { rules, tabId }: { rules: string; tabId: number | null }, wanted: Wanted): ExportSnapshot | null {
  if (!records.length) return null;
  const { format, prompt, now } = wanted;
  const written = format === "timeline" ? records.map((record) => ({ ...record, doc: forTimeline(record.doc) })) : records;
  const docs = written.map(({ doc }) => doc as unknown as ExportDocument);
  const timeline = format === "timeline" ? buildTimeline(docs, now) : null;
  const text = renderCollection(records, format, { now, boundary }, prompt, collection, timeline ?? undefined);
  const tokens = estimateTokens(text);
  const workNotes = workNotesIn(docs);
  const tables = records.map(({ doc }) => doc.table);
  return Object.freeze({
    text, format, tokens, takenAt: now, tabId, recordId: null, scope: "all", rules, workNotes,
    mayCopy: mayCopyAll(tables, wanted),
    // One record that falls short of what is required is enough for all of them to.
    facts: { tables, redacted: records.every(({ redaction }) => redaction?.looksForAll), privacy: records.every(({ doc }) => doc.privacy), workNotes: workNotes.length },
    summary: withTimes(summarizeCollection(written, tokens), timeline),
    warning: null,
    // It is not the last export of any one record, which would then seem to have been exported in full.
    remember: () => null,
  } satisfies ExportSnapshot);
}

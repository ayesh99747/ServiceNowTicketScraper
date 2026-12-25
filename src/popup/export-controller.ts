import { selectEntries } from "../shared/activity-filter.ts";
import { isCopyable, loadUncopyable } from "../shared/copy-policy.ts";
import { buildExport, type ExportDocument, type ExportFormat, includedFields } from "../shared/export.ts";
import { CHATS } from "../shared/chats.ts";
import { renderCollection } from "../shared/collection.ts";
import { findingsIn } from "../shared/findings.ts";
import { type Changes, changesSince, type LastExport, markOf, remember, type Scope } from "../shared/last-export.ts";
import { renderJson } from "../shared/json.ts";
import { renderMarkdown } from "../shared/markdown.ts";
import { renderText } from "../shared/plain-text.ts";
import { allPrompts, loadOutput, type OutputSettings, type Prompt, saveOutput, savePrompts } from "../shared/prompts.ts";
import { suggestFields, withPolicy } from "../shared/redact.ts";
import { buildTimeline, forTimeline, renderTimeline, timeProblem } from "../shared/timeline.ts";
import { estimateTokens } from "../shared/tokens.ts";
import { renderActivity } from "./activity-panel.ts";
import { canOpen, renderChats } from "./chat-bar.ts";
import { $ } from "./dom.ts";
import { type ExportSummary, summarize, summarizeChanges, summarizeCollection } from "./export-summary.ts";
import { chosenRecords, collectionState, renderComparison, renderList } from "./collection-panel.ts";
import { forgetExports, rememberExport } from "./last-export.ts";
import { renderNotice } from "./load-panel.ts";
import { setUpOutput, showOutputSettings } from "./output-bar.ts";
import { renderIntro } from "./privacy-intro.ts";
import { keepSaved, setStatus } from "./problems.ts";
import { session } from "./record-session.ts";
import { isCollecting } from "./view.ts";
import { showSummary } from "./summary-bar.ts";
import { showFindings, showPreview, showSuggestions, showWholePreview } from "./redaction-panel.ts";

/** Writes the export, shows it and copies it. The format and prompt are the same for all records. */

let output: OutputSettings = { format: "markdown", promptId: null, confirmChat: false };
let savedPrompts: Prompt[] = [];
let uncopyable: string[] = [];
/** Works out what to remember of the export on show. Holds its record, so it goes when that does. */
let exportedNow: (() => LastExport | null) | null = null;
export const forgetExport = () => void (exportedNow = null);
const boundary = crypto.randomUUID().slice(0, 8);
const RENDERERS: Record<ExportFormat, typeof renderMarkdown> = { markdown: renderMarkdown, text: renderText, json: renderJson, timeline: renderTimeline };

/** For a timeline, with what keeps it from telling the time. */
function withTimes(summary: ExportSummary, docs: Parameters<typeof buildTimeline>[0]): ExportSummary {
  const problem = output.format === "timeline" ? timeProblem(buildTimeline(docs, new Date())) : null;
  return problem ? { ...summary, checks: [{ text: problem, isFine: false }, ...summary.checks] } : summary;
}

/** Writes the export again and brings everything that describes it up to date. */
export function renderOutput(): void {
  if (isCollecting()) return renderCollected();
  const { current, narrowing } = session;
  if (!current) return;
  const { record, prefs, policy, sensitiveFields } = current;
  const redacted = session.redacted(current);
  const { enabled, kinds, suggestions } = withPolicy(current.redaction, policy);
  const now = new Date();
  // Redaction keeps the entries in their places, so what is chosen on the original holds for the copy.
  const selection = selectEntries(record, prefs, narrowing, now);
  const isTimeline = output.format === "timeline";
  // A timeline is always of the whole time. It lacks most of the record, so it is no export to compare with either.
  const { scope, last } = isTimeline ? { scope: "all" as const, last: null } : session;
  const changes = scope === "all" || !last ? null : changesSince(last, scope, record, prefs);
  const shape = (doc: ExportDocument) => (isTimeline ? forTimeline(doc) : doc);
  const build = (replaced: number, only: Changes | null = changes) => shape(buildExport(redacted.record, prefs, { now, changes: only, boundary, selection, lookalikes: redacted.lookalikes, redacted: enabled ? replaced : null }));
  const render = RENDERERS[output.format];
  // The count goes into the export, and is only known once it has been written.
  const draft = build(0);
  const findings = redacted.findings.length ? findingsIn(render(draft), draft, redacted.findings) : [];
  const replaced = findings.filter(({ finding }) => !finding.kept).length;
  const exported = render(replaced ? build(replaced) : draft, allPrompts(savedPrompts).find(({ id }) => id === output.promptId)?.text);
  session.exported = exported;
  exportedNow = () => isTimeline ? null : remember({ record, identity: session.recordId, prefs, selection, scope, findings: findings.map(({ finding }) => finding), at: now }, session.latest);
  showPreview(exported, findings.map(({ finding }) => finding));
  showFindings(findings, policy);
  showSuggestions(enabled && kinds.sensitive ? suggestFields(record.fields, suggestions, new Set([...sensitiveFields, ...policy.sensitiveFields])) : []);
  const chosen = changes || isTimeline ? draft.fields.length : includedFields(record, prefs).length;
  const entries = draft.entries.length;
  const workNotes = draft.entries.filter(({ kind }) => kind === "work_note");
  const looksForAll = Object.values(kinds).every(Boolean);
  const tokens = estimateTokens(exported);
  const mayCopy = canCopy();
  showCopy(mayCopy, "Your organisation does not allow records of this table to be copied.");
  const summary = withTimes(summarize({ doc: draft, record: redacted.record, redaction: enabled ? { replaced, leftIn: findings.length - replaced, looksForAll } : null, tokens }), [draft]);
  showSummary(summary);
  renderChats({
    mayCopy,
    // The chat it opens is always a new one, even with the same company.
    warning: changes && last ? `This opens a new conversation, which does not have the earlier export (${describeLast(last)}). To go on in the one that has it, copy this and paste it there` : null,
    facts: { tables: [record.table], redacted: enabled && looksForAll, privacy: prefs.privacy, workNotes: workNotes.length },
    askFirst: output.confirmChat,
    summary,
    workNotes,
  });
  $("collect").title = canExport() ? "Keeps this record in memory, as it would be exported now, to compare or export with others" : "Keeps this record in memory, to compare with others only. Your organisation does not allow records of this table to be copied or opened in an AI chat.";
  $("field-count").textContent = isTimeline ? "Activity only" : `${chosen} of ${record.fields.length} fields`;
  $("size").textContent = `${exported.length.toLocaleString()} characters, ~${tokens.toLocaleString()} tokens, ${entries} activity ${entries === 1 ? "entry" : "entries"}${enabled ? `, ${replaced} ${replaced === 1 ? "value" : "values"} redacted` : ""}`;
  setStatus("");
  renderNotice(record, prefs);
  renderPrivacy(chosen, draft);
  let news: News | null = null;
  if (last) {
    const delta = build(0, scope === "changes" ? changes : changesSince(last, "changes", record, prefs));
    news = { lines: summarizeChanges(delta), saved: estimateTokens(render(build(0, null))) - estimateTokens(render(delta)) };
  }
  showScope(scope, last, !!changes && !chosen && !entries && !draft.attachments.length, news);
  renderIntro({ privacy: prefs.privacy, redaction: enabled, enforced: policy.enforced });
  renderActivity({ activity: record.activity, shown: redacted.record.activity.entries, prefs, narrowing, selection });
}

function showCopy(allowed: boolean, reason: string): void {
  $<HTMLButtonElement>("copy").disabled = !allowed;
  $("copy-reason").hidden = allowed || !reason;
  $("copy-reason").textContent = reason;
}

/** The selected records of the collection, which take the place of the one on screen. */
let collected = "";
function renderCollected(): void {
  const records = chosenRecords();
  const isEmpty = !records.length;
  collected = isEmpty ? "" : renderCollection(records, output.format, { now: new Date(), boundary }, allPrompts(savedPrompts).find(({ id }) => id === output.promptId)?.text, collectionState().collection ?? {});
  const tokens = estimateTokens(collected);
  const { current } = session;
  renderList(tokens, current && { identity: session.recordId, mark: markOf(current.record) });
  renderComparison();
  showPreview(collected, []);
  showCopy(canCopy(), isEmpty ? "" : "Your organisation does not allow some of these records to be copied.");
  const workNotes = records.flatMap(({ doc }) => doc.entries.filter(({ kind }) => kind === "work_note"));
  const summed = output.format === "timeline" ? records.map((record) => ({ ...record, doc: forTimeline(record.doc) })) : records;
  const summary = withTimes(summarizeCollection(summed, tokens), summed.map(({ doc }) => doc));
  showSummary(isEmpty ? null : summary);
  renderChats({
    mayCopy: canCopy(),
    warning: null,
    // One record that falls short of what is required is enough for all of them to.
    facts: { tables: records.map(({ doc }) => doc.table), redacted: records.every(({ redaction }) => redaction?.looksForAll), privacy: records.every(({ doc }) => doc.privacy), workNotes: workNotes.length },
    askFirst: output.confirmChat,
    summary,
    workNotes,
    collection: { isEmpty },
  });
  $("field-count").textContent = `${records.length} of ${collectionState().collection?.records.length ?? 0} records`;
  $("size").textContent = `${collected.length.toLocaleString()} characters, ~${tokens.toLocaleString()} tokens`;
  setStatus("");
}

/** Says what a privacy-mode export still holds, since nothing can check free text for the user. */
function renderPrivacy(chosen: number, { privacy, entries, attachments: { length: files } }: ExportDocument): void {
  const summary = $("privacy-summary");
  summary.hidden = !privacy;
  const kinds = (["comment", "work_note", "email"] as const)
    .map((kind) => ({ kind, count: entries.filter((entry) => entry.kind === kind).length }))
    .filter(({ count }) => count)
    .map(({ kind, count }) => `${count} ${{ comment: "comment", work_note: "work note", email: "email" }[kind]}${count === 1 ? "" : "s"}`);
  const still = [...(chosen || output.format !== "timeline" ? [`${chosen} selected ${chosen === 1 ? "field" : "fields"}`] : []), ...kinds, ...(files ? [`${files} attachment ${files === 1 ? "name" : "names"}`] : [])];
  const text = `Still included: ${new Intl.ListFormat("en").format(still) || "nothing"}.${kinds.length ? " Their full text, authors and dates are copied, and can mention names or values you left out." : ""}`;
  if (summary.textContent !== text) summary.textContent = text;
}

const timeOf = (at: number) => {
  const date = new Date(at);
  const isToday = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(undefined, isToday ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" });
};

/** When it was, and where it went. */
function describeLast({ at, to }: LastExport): string {
  const chat = CHATS.find(({ id }) => id === to);
  return `${timeOf(at)}${chat ? `, pasted into ${chat.name}` : to ? ", copied" : ""}`;
}

/** What is new since the last export, and how many tokens it takes less than the entire record. */
interface News {
  lines: string[];
  saved: number;
}

/** Offered once there is something to compare with. */
function showScope(scope: Scope, last: LastExport | null, isEmpty: boolean, news: News | null): void {
  $("scope-row").hidden = $("changes").hidden = !last;
  if (!last) return;
  const { lines, saved } = news ?? { lines: [], saved: 0 };
  $("changes-last").textContent = `Last export: ${describeLast(last)}`;
  $("changes-list").hidden = $("changes-review").hidden = !lines.length;
  $("changes-copy").hidden = !lines.length || !canCopy();
  $("changes-list").textContent = [...lines, ...(saved > 0 ? [`saves ~${saved.toLocaleString()} tokens`] : [])].join(" · ");
  const select = $<HTMLSelectElement>("scope");
  select.value = scope;
  const option = select.querySelector<HTMLOptionElement>("[value=changes]")!;
  const text = `Changes since last export (${timeOf(last.at)})`;
  if (option.text !== text) option.text = text;
  $("scope-note").textContent = isEmpty || !lines.length ? "Nothing new" : "";
}

/** Of whatever is on show. */
const tablesShown = () => (isCollecting() ? chosenRecords().map(({ doc }) => doc.table) : session.current ? [session.current.record.table] : []);
const canCopy = () => tablesShown().length > 0 && tablesShown().every((table) => isCopyable(table, uncopyable));

/** Whether there is any way out for what is on show. Without one, a record can still be compared. */
export const canExport = () => canCopy() || canOpen();

/** The export with the time of now, and what to remember of it once it was used. Null when there is nothing to export. */
export function exportNow(): { text: string; last: LastExport | null } | null {
  if (isCollecting()) {
    if (collectionState().comparing) return null;
    renderOutput();
    // It is not the last export of any one record, which would then seem to have been exported in full.
    return collected ? { text: collected, last: null } : null;
  }
  if (!session.current) return null;
  renderOutput();
  return { text: session.exported, last: exportedNow!() };
}

export async function copyExport(): Promise<boolean> {
  const ready = exportNow();
  if (!ready || !canCopy()) return false;
  try {
    await navigator.clipboard.writeText(ready.text);
  } catch {
    showWholePreview();
    renderOutput();
    setStatus("Copy failed. Select the preview text and copy it.", true);
    return false;
  }
  await rememberExport(ready.last && { ...ready.last, to: "clipboard" });
  // Not written again, so that the preview stays exactly what was copied.
  if (ready.last && session.scope === "all") showScope("all", session.last, false, null);
  setStatus("Copied to clipboard");
  return true;
}

/** With what the organisation says about copying. Rejects if either could not be read. */
export async function loadOutputSettings(): Promise<void> {
  const [{ settings, saved }, tables] = await Promise.all([loadOutput(), loadUncopyable()]);
  uncopyable = tables;
  output = settings;
  savedPrompts = saved;
  showOutputSettings({ settings, saved });
}

/** Brings the whole export into view, to be read before it goes anywhere. */
export function showExport(): void {
  showWholePreview();
  renderOutput();
  $("preview").scrollIntoView({ block: "nearest" });
  $("preview").focus();
}

export function changeOutput(settings: Partial<OutputSettings>): void {
  output = { ...output, ...settings };
  const chosen = output;
  keepSaved("output", () => saveOutput(chosen));
  showOutputSettings({ settings: output, saved: savedPrompts });
  renderOutput();
}

function keepPrompts(): void {
  const prompts = savedPrompts;
  keepSaved("prompts", () => savePrompts(prompts));
}

export function setUpExport(): void {
  setUpOutput({
    change: changeOutput,
    save(prompt) {
      savedPrompts = [...savedPrompts.filter(({ id }) => id !== prompt.id), prompt];
      keepPrompts();
      changeOutput({ promptId: prompt.id });
    },
    remove(removed) {
      savedPrompts = savedPrompts.filter(({ id }) => id !== removed);
      keepPrompts();
      changeOutput({ promptId: allPrompts(savedPrompts).some(({ id }) => id === removed) ? removed : null });
    },
  });
  $("copy").addEventListener("click", () => void copyExport());
  $("scope").addEventListener("change", (event) => {
    session.scope = (event.target as HTMLSelectElement).value as Scope;
    renderOutput();
  });
  const showChanges = () => {
    session.scope = "changes";
    renderOutput();
  };
  $("changes-review").addEventListener("click", () => {
    showChanges();
    showExport();
  });
  $("changes-copy").addEventListener("click", () => {
    showChanges();
    void copyExport();
  });
  $("changes-forget").addEventListener("click", () => {
    forgetExports();
    renderOutput();
    $("copy").focus(); // The button is gone.
  });
  // The preview, the values in the lists and the review before pasting could be copied by hand.
  for (const type of ["copy", "cut", "dragstart"]) {
    document.addEventListener(type, (event) => {
      if (tablesShown().length && !canCopy() && !(event.target as Element).closest?.("input, textarea")) event.preventDefault();
    });
  }
}

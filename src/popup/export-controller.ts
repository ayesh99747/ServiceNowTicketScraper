import { selectEntries } from "../shared/activity-filter.ts";
import { isCopyable, loadUncopyable } from "../shared/copy-policy.ts";
import { buildExport, type ExportDocument, type ExportFormat, includedFields } from "../shared/export.ts";
import { changesSince, type LastExport, remember, type Scope } from "../shared/last-export.ts";
import { renderJson } from "../shared/json.ts";
import { renderMarkdown } from "../shared/markdown.ts";
import { renderText } from "../shared/plain-text.ts";
import { allPrompts, loadOutput, type OutputSettings, type Prompt, saveOutput, savePrompts } from "../shared/prompts.ts";
import { suggestFields, withPolicy } from "../shared/redact.ts";
import { estimateTokens } from "../shared/tokens.ts";
import { renderActivity } from "./activity-panel.ts";
import { renderChats } from "./chat-bar.ts";
import { $ } from "./dom.ts";
import { summarize } from "./export-summary.ts";
import { rememberExport } from "./last-export.ts";
import { renderNotice } from "./load-panel.ts";
import { setUpOutput, showOutputSettings } from "./output-bar.ts";
import { renderIntro } from "./privacy-intro.ts";
import { keepSaved, setStatus } from "./problems.ts";
import { session } from "./record-session.ts";
import { findingsIn, showFindings, showPreview, showSuggestions, showWholePreview } from "./redaction-panel.ts";

/** Writes the export, shows it and copies it. The format and prompt are the same for all records. */

let output: OutputSettings = { format: "markdown", promptId: null, confirmChat: false };
let savedPrompts: Prompt[] = [];
let uncopyable: string[] = [];
/** Works out what to remember of the export on show. Holds its record, so it goes when that does. */
let exportedNow: (() => LastExport) | null = null;
export const forgetExport = () => void (exportedNow = null);
const boundary = crypto.randomUUID().slice(0, 8);
const RENDERERS: Record<ExportFormat, typeof renderMarkdown> = { markdown: renderMarkdown, text: renderText, json: renderJson };

/** Writes the export again and brings everything that describes it up to date. */
export function renderOutput(): void {
  const { current, narrowing } = session;
  if (!current) return;
  const { record, prefs, policy, sensitiveFields } = current;
  const redacted = session.redacted(current);
  const { enabled, kinds, suggestions } = withPolicy(current.redaction, policy);
  const now = new Date();
  // Redaction keeps the entries in their places, so what is chosen on the original holds for the copy.
  const selection = selectEntries(record, prefs, narrowing, now);
  const { scope, last } = session;
  const changes = scope === "all" || !last ? null : changesSince(last, scope, record, prefs);
  const build = (replaced: number) => buildExport(redacted.record, prefs, { now, changes, boundary, selection, lookalikes: redacted.lookalikes, redacted: enabled ? replaced : null });
  const render = RENDERERS[output.format];
  // The count goes into the export, and is only known once it has been written.
  const draft = build(0);
  const findings = redacted.findings.length ? findingsIn(render(draft), draft, redacted.findings) : [];
  const replaced = findings.filter(({ finding }) => !finding.kept).length;
  const exported = render(replaced ? build(replaced) : draft, allPrompts(savedPrompts).find(({ id }) => id === output.promptId)?.text);
  session.exported = exported;
  exportedNow = () => remember({ record, identity: session.recordId, prefs, selection, scope, findings: findings.map(({ finding }) => finding), at: now }, session.latest);
  showPreview(exported, findings.map(({ finding }) => finding));
  showFindings(findings, policy);
  showSuggestions(enabled && kinds.sensitive ? suggestFields(record.fields, suggestions, new Set([...sensitiveFields, ...policy.sensitiveFields])) : []);
  const chosen = changes ? draft.fields.length : includedFields(record, prefs).length;
  const entries = draft.entries.length;
  const workNotes = draft.entries.filter(({ kind }) => kind === "work_note");
  const looksForAll = Object.values(kinds).every(Boolean);
  const tokens = estimateTokens(exported);
  const mayCopy = isCopyable(record.table, uncopyable);
  $<HTMLButtonElement>("copy").disabled = !mayCopy;
  $("copy-reason").hidden = mayCopy;
  renderChats({
    mayCopy,
    facts: { table: record.table, redacted: enabled && looksForAll, privacy: prefs.privacy, workNotes: workNotes.length },
    askFirst: output.confirmChat,
    summary: summarize({ doc: draft, record: redacted.record, redaction: enabled ? { replaced, leftIn: findings.length - replaced, looksForAll } : null, tokens }),
    workNotes,
  });
  $("field-count").textContent = `${chosen} of ${record.fields.length} fields`;
  $("size").textContent = `${exported.length.toLocaleString()} characters, ~${tokens.toLocaleString()} tokens, ${entries} activity ${entries === 1 ? "entry" : "entries"}${enabled ? `, ${replaced} ${replaced === 1 ? "value" : "values"} redacted` : ""}`;
  setStatus("");
  renderNotice(record, prefs);
  renderPrivacy(chosen, draft);
  showScope(scope, last, !!changes && !chosen && !entries && !draft.attachments.length);
  renderIntro({ privacy: prefs.privacy, redaction: enabled, enforced: policy.enforced });
  renderActivity({ activity: record.activity, shown: redacted.record.activity.entries, prefs, narrowing, selection });
}

/** Says what a privacy-mode export still holds, since nothing can check free text for the user. */
function renderPrivacy(chosen: number, { privacy, entries, attachments: { length: files } }: ExportDocument): void {
  const summary = $("privacy-summary");
  summary.hidden = !privacy;
  const kinds = (["comment", "work_note", "email"] as const)
    .map((kind) => ({ kind, count: entries.filter((entry) => entry.kind === kind).length }))
    .filter(({ count }) => count)
    .map(({ kind, count }) => `${count} ${{ comment: "comment", work_note: "work note", email: "email" }[kind]}${count === 1 ? "" : "s"}`);
  const still = [`${chosen} selected ${chosen === 1 ? "field" : "fields"}`, ...kinds, ...(files ? [`${files} attachment ${files === 1 ? "name" : "names"}`] : [])];
  const text = `Still included: ${new Intl.ListFormat("en").format(still)}.${kinds.length ? " Their full text, authors and dates are copied, and can mention names or values you left out." : ""}`;
  if (summary.textContent !== text) summary.textContent = text;
}

const timeOf = (at: number) => {
  const date = new Date(at);
  const isToday = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(undefined, isToday ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" });
};

/** Offered once there is something to compare with. */
function showScope(scope: Scope, last: LastExport | null, isEmpty: boolean): void {
  $("scope-row").hidden = !last;
  if (!last) return;
  const select = $<HTMLSelectElement>("scope");
  select.value = scope;
  const option = select.querySelector<HTMLOptionElement>("[value=changes]")!;
  const text = `Changes since last export (${timeOf(last.at)})`;
  if (option.text !== text) option.text = text;
  $("scope-note").textContent = isEmpty ? "Nothing new" : "";
}

const canCopy = () => !!session.current && isCopyable(session.current.record.table, uncopyable);

/** The export with the time of now, and what to remember of it once it was used. Null when there is nothing to export. */
export function exportNow(): { text: string; last: LastExport } | null {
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
  await rememberExport(ready.last);
  // Not written again, so that the preview stays exactly what was copied.
  if (session.scope === "all") showScope("all", session.last, false);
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
  // The preview, the values in the lists and the review before pasting could be copied by hand.
  for (const type of ["copy", "cut", "dragstart"]) {
    document.addEventListener(type, (event) => {
      if (session.current && !canCopy() && !(event.target as Element).closest?.("input, textarea")) event.preventDefault();
    });
  }
}

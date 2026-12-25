import { selectEntries, type Selection } from "../shared/activity-filter.ts";
import { isCopyable, loadUncopyable } from "../shared/copy-policy.ts";
import { buildExport, type ExportFormat, includedAttachments, includedEntries, includedFields } from "../shared/export.ts";
import { renderJson } from "../shared/json.ts";
import { renderMarkdown } from "../shared/markdown.ts";
import { renderText } from "../shared/plain-text.ts";
import type { TablePreferences } from "../shared/preferences.ts";
import { allPrompts, loadOutput, type OutputSettings, type Prompt, saveOutput, savePrompts } from "../shared/prompts.ts";
import { suggestFields, withPolicy } from "../shared/redact.ts";
import { estimateTokens } from "../shared/tokens.ts";
import type { RecordSnapshot } from "../shared/types.ts";
import { renderActivity } from "./activity-panel.ts";
import { renderChats } from "./chat-bar.ts";
import { $ } from "./dom.ts";
import { renderNotice } from "./load-panel.ts";
import { setUpOutput, showOutputSettings } from "./output-bar.ts";
import { renderIntro } from "./privacy-intro.ts";
import { keepSaved, setStatus } from "./problems.ts";
import { session } from "./record-session.ts";
import { findingsIn, showFindings, showPreview, showSuggestions, showWholePreview } from "./redaction-panel.ts";

/** Writes the export, shows it and copies it. The format and prompt are the same for all records. */

let output: OutputSettings = { format: "markdown", promptId: null };
let savedPrompts: Prompt[] = [];
let uncopyable: string[] = [];
const boundary = crypto.randomUUID().slice(0, 8);
const RENDERERS: Record<ExportFormat, typeof renderMarkdown> = { markdown: renderMarkdown, text: renderText, json: renderJson };

const counted = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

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
  const build = (replaced: number) => buildExport(redacted.record, prefs, { now, boundary, selection, lookalikes: redacted.lookalikes, redacted: enabled ? replaced : null });
  const render = RENDERERS[output.format];
  // The count goes into the export, and is only known once it has been written.
  const draft = build(0);
  const findings = redacted.findings.length ? findingsIn(render(draft), draft, redacted.findings) : [];
  const replaced = findings.filter(({ finding }) => !finding.kept).length;
  const exported = render(replaced ? build(replaced) : draft, allPrompts(savedPrompts).find(({ id }) => id === output.promptId)?.text);
  session.exported = exported;
  showPreview(exported, findings.map(({ finding }) => finding));
  showFindings(findings, policy);
  showSuggestions(enabled && kinds.sensitive ? suggestFields(record.fields, suggestions, new Set([...sensitiveFields, ...policy.sensitiveFields])) : []);
  const chosen = includedFields(record, prefs).length;
  const entries = selection.chosen.size;
  const workNotes = includedEntries(redacted.record, prefs, selection).filter(({ kind }) => kind === "work_note");
  const files = draft.attachments.length;
  const mayCopy = isCopyable(record.table, uncopyable);
  $<HTMLButtonElement>("copy").disabled = !mayCopy;
  $("copy-reason").hidden = mayCopy;
  renderChats({
    mayCopy,
    facts: { table: record.table, redacted: enabled && Object.values(kinds).every(Boolean), privacy: prefs.privacy, workNotes: workNotes.length },
    lines: [
      `${counted(draft.fields.length, "field")} and ${counted(entries, "activity entry", "activity entries")}, of which ${counted(workNotes.length, "internal work note")}`,
      ...(files ? [counted(files, "attachment name")] : []),
      enabled ? `Redaction on: ${counted(replaced, "value")} replaced${findings.length > replaced ? `, ${findings.length - replaced} left in` : ""}` : "Redaction off",
      `Privacy mode ${prefs.privacy ? "on" : "off"}`,
    ],
    workNotes,
  });
  $("field-count").textContent = `${chosen} of ${record.fields.length} fields`;
  $("size").textContent = `${exported.length.toLocaleString()} characters, ~${estimateTokens(exported).toLocaleString()} tokens, ${entries} activity ${entries === 1 ? "entry" : "entries"}${enabled ? `, ${replaced} ${replaced === 1 ? "value" : "values"} redacted` : ""}`;
  setStatus("");
  renderNotice(record, prefs);
  renderPrivacy(chosen, record, prefs, selection);
  renderIntro({ privacy: prefs.privacy, redaction: enabled, enforced: policy.enforced });
  renderActivity({ activity: record.activity, shown: redacted.record.activity.entries, prefs, narrowing, selection });
}

/** Says what a privacy-mode export still holds, since nothing can check free text for the user. */
function renderPrivacy(chosen: number, record: RecordSnapshot, prefs: TablePreferences, selection: Selection): void {
  const summary = $("privacy-summary");
  summary.hidden = !prefs.privacy;
  const entries = includedEntries(record, prefs, selection);
  const kinds = (["comment", "work_note", "email"] as const)
    .map((kind) => ({ kind, count: entries.filter((entry) => entry.kind === kind).length }))
    .filter(({ count }) => count)
    .map(({ kind, count }) => `${count} ${{ comment: "comment", work_note: "work note", email: "email" }[kind]}${count === 1 ? "" : "s"}`);
  const files = includedAttachments(record, prefs).length;
  const still = [`${chosen} selected ${chosen === 1 ? "field" : "fields"}`, ...kinds, ...(files ? [`${files} attachment ${files === 1 ? "name" : "names"}`] : [])];
  const text = `Still included: ${new Intl.ListFormat("en").format(still)}.${kinds.length ? " Their full text, authors and dates are copied, and can mention names or values you left out." : ""}`;
  if (summary.textContent !== text) summary.textContent = text;
}

const canCopy = () => !!session.current && isCopyable(session.current.record.table, uncopyable);

/** The export with the time of now, or null when there is nothing to export. */
export function exportNow(): string | null {
  if (!session.current) return null;
  renderOutput();
  return session.exported;
}

export async function copyExport(): Promise<boolean> {
  const text = exportNow();
  if (text === null || !canCopy()) return false;
  try {
    await navigator.clipboard.writeText(text);
    setStatus("Copied to clipboard");
    return true;
  } catch {
    showWholePreview();
    renderOutput();
    setStatus("Copy failed. Select the preview text and copy it.", true);
    return false;
  }
}

/** With what the organisation says about copying. Rejects if either could not be read. */
export async function loadOutputSettings(): Promise<void> {
  const [{ settings, saved }, tables] = await Promise.all([loadOutput(), loadUncopyable()]);
  uncopyable = tables;
  output = settings;
  savedPrompts = saved;
  showOutputSettings({ settings, saved });
}

function changeOutput(settings: Partial<OutputSettings>): void {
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
  // The preview, the values in the lists and the review before pasting could be copied by hand.
  for (const type of ["copy", "cut", "dragstart"]) {
    document.addEventListener(type, (event) => {
      if (session.current && !canCopy() && !(event.target as Element).closest?.("input, textarea")) event.preventDefault();
    });
  }
}

import { loadUncopyable } from "../../shared/policy/copy-policy.ts";
import { includedFields } from "../../shared/export/export.ts";
import { type LastExport, markOf, type Scope } from "../../shared/export/last-export.ts";
import { REDRAW } from "../../shared/limits.ts";
import { allPrompts, loadOutput, type OutputSettings, type Prompt, saveOutput, savePrompts } from "../../shared/export/prompts.ts";
import { suggestFields, withPolicy } from "../../shared/privacy/redact.ts";
import { renderActivity } from "../components/activity-panel.ts";
import { canOpen, renderChats } from "../components/chat-bar.ts";
import { $ } from "../dom.ts";
import { chosenRecords, collectionState, renderComparison, renderList } from "../components/collection-panel.ts";
import { describeLast, type ExportSnapshot, type RecordExport, takeCollection, takeRecord, timeOf, type Wanted } from "../session/export-snapshot.ts";
import { forgetExports, rememberExport } from "../session/last-export.ts";
import { renderNotice } from "../components/load-panel.ts";
import { setUpOutput, showOutputSettings } from "../components/output-bar.ts";
import { renderIntro } from "../components/privacy-intro.ts";
import { keepSaved, setStatus } from "../problems.ts";
import { session } from "../session/record-session.ts";
import { isCollecting } from "../view.ts";
import { showSummary } from "../components/summary-bar.ts";
import { showFindings, showPreview, showSuggestions, showWholePreview } from "../components/redaction-panel.ts";

/** Shows the export and copies it. The format and prompt are the same for all records. */

let output: OutputSettings = { format: "markdown", promptId: null, confirmChat: false };
let savedPrompts: Prompt[] = [];
let uncopyable: string[] = [];
/** Of the collection, while that is on show. The record's own is in the session, which drops it in time. */
let collected: ExportSnapshot | null = null;

const wanted = (): Wanted => ({ format: output.format, prompt: allPrompts(savedPrompts).find(({ id }) => id === output.promptId)?.text ?? "", uncopyable, now: new Date() });
/** The record on screen as it would be exported now, whether or not that is what is on show. */
export const takeCurrent = (): RecordExport | null => takeRecord(session, wanted());

let drawing: ReturnType<typeof setTimeout> | undefined;
/** For while the user types. Whatever uses the export draws it first, so it never has to wait for this. */
export function renderSoon(): void {
  clearTimeout(drawing);
  drawing = setTimeout(renderOutput, REDRAW);
}

/** Writes the export again and brings everything that describes it up to date. */
export function renderOutput(): void {
  clearTimeout(drawing);
  if (isCollecting()) return renderCollected();
  collected = null;
  const taken = takeCurrent();
  session.snapshot = taken;
  if (!taken) return;
  const { current, narrowing } = session;
  const { record, prefs, policy, sensitiveFields } = current!;
  const { enabled, kinds, suggestions } = withPolicy(current!.redaction, policy);
  const { doc, findings, redacted, redaction, selection, last, news, text, tokens } = taken;
  const isTimeline = taken.format === "timeline";
  showPreview(text, findings.map(({ finding }) => finding));
  showFindings(findings, policy);
  showSuggestions(enabled && kinds.sensitive ? suggestFields(record.fields, suggestions, new Set([...sensitiveFields, ...policy.sensitiveFields])) : []);
  const chosen = doc.since || isTimeline ? doc.fields.length : includedFields(record, prefs).length;
  const entries = doc.entries.length;
  showCopy(taken.mayCopy, "Your organisation does not allow records of this table to be copied.");
  showSummary(taken.summary);
  renderChats(taken, output.confirmChat);
  $("collect").title = canExport(taken) ? "Keeps this record in memory, as it would be exported now, to compare or export with others" : "Keeps this record in memory, to compare with others only. Your organisation does not allow records of this table to be copied or opened in an AI chat.";
  $("field-count").textContent = isTimeline ? "Activity only" : `${chosen} of ${record.fields.length} fields`;
  $("size").textContent = `${text.length.toLocaleString()} characters, ~${tokens.toLocaleString()} tokens, ${entries} activity ${entries === 1 ? "entry" : "entries"}${redaction ? `, ${redaction.replaced} ${redaction.replaced === 1 ? "value" : "values"} redacted` : ""}`;
  setStatus("");
  renderNotice(record, prefs);
  renderPrivacy(chosen, taken);
  showScope(taken, last, !!doc.since && !chosen && !entries && !doc.attachments.length, news);
  renderIntro({ privacy: prefs.privacy, redaction: enabled, enforced: policy.enforced });
  renderActivity({ activity: record.activity, shown: redacted.record.activity.entries, prefs, narrowing, selection });
}

function showCopy(allowed: boolean, reason: string): void {
  $<HTMLButtonElement>("copy").disabled = !allowed;
  $("copy-reason").hidden = allowed || !reason;
  $("copy-reason").textContent = reason;
}

/** The selected records of the collection, which take the place of the one on screen. */
function renderCollected(): void {
  const records = chosenRecords();
  const { collection, rules } = collectionState();
  const { current, recordId, tabId } = session;
  collected = takeCollection(records, collection ?? {}, { rules, tabId }, wanted());
  const { text = "", tokens = 0, summary = null, mayCopy = false } = collected ?? {};
  renderList(tokens, current && { identity: recordId, mark: markOf(current.record) });
  renderComparison();
  showPreview(text, []);
  showCopy(mayCopy, collected ? "Your organisation does not allow some of these records to be copied." : "");
  showSummary(summary);
  renderChats(collected, output.confirmChat);
  $("field-count").textContent = `${records.length} of ${collection?.records.length ?? 0} records`;
  $("size").textContent = `${text.length.toLocaleString()} characters, ~${tokens.toLocaleString()} tokens`;
  setStatus("");
}

/** Says what a privacy-mode export still holds, since nothing can check free text for the user. */
function renderPrivacy(chosen: number, { format, doc: { privacy, entries, attachments: { length: files } } }: RecordExport): void {
  const summary = $("privacy-summary");
  summary.hidden = !privacy;
  const kinds = (["comment", "work_note", "email"] as const)
    .map((kind) => ({ kind, count: entries.filter((entry) => entry.kind === kind).length }))
    .filter(({ count }) => count)
    .map(({ kind, count }) => `${count} ${{ comment: "comment", work_note: "work note", email: "email" }[kind]}${count === 1 ? "" : "s"}`);
  const still = [...(chosen || format !== "timeline" ? [`${chosen} selected ${chosen === 1 ? "field" : "fields"}`] : []), ...kinds, ...(files ? [`${files} attachment ${files === 1 ? "name" : "names"}`] : [])];
  const text = `Still included: ${new Intl.ListFormat("en").format(still) || "nothing"}.${kinds.length ? " Their full text, authors and dates are copied, and can mention names or values you left out." : ""}`;
  if (summary.textContent !== text) summary.textContent = text;
}

/** Offered once there is something to compare with. */
function showScope({ scope, mayCopy }: ExportSnapshot, last: LastExport | null, isEmpty: boolean, news: RecordExport["news"]): void {
  $("scope-row").hidden = $("changes").hidden = !last;
  if (!last) return;
  const { lines, saved } = news ?? { lines: [], saved: 0 };
  $("changes-last").textContent = `Last export: ${describeLast(last)}`;
  $("changes-list").hidden = $("changes-review").hidden = !lines.length;
  $("changes-copy").hidden = !lines.length || !mayCopy;
  $("changes-list").textContent = [...lines, ...(saved > 0 ? [`saves ~${saved.toLocaleString()} tokens`] : [])].join(" · ");
  const select = $<HTMLSelectElement>("scope");
  select.value = scope;
  const option = select.querySelector<HTMLOptionElement>("[value=changes]")!;
  const text = `Changes since last export (${timeOf(last.at)})`;
  if (option.text !== text) option.text = text;
  $("scope-note").textContent = isEmpty || !lines.length ? "Nothing new" : "";
}

const shown = (): ExportSnapshot | null => (isCollecting() ? collected : session.snapshot);
/** Whether the user is still looking at what this was taken from. Ask again after waiting for anything. */
const isOnShow = ({ tabId, recordId }: ExportSnapshot) => tabId === session.tabId && recordId === (isCollecting() ? null : session.recordId);

/** Whether there is any way out for it. Without one, a record can still be compared. */
export const canExport = ({ mayCopy, facts }: ExportSnapshot) => mayCopy || canOpen(facts);

/** Takes the export anew, with the time of now, and shows that very one. Null when there is nothing to export. */
export function exportNow(): ExportSnapshot | null {
  if (isCollecting() && collectionState().comparing) return null;
  renderOutput();
  return shown();
}

export async function copyExport(): Promise<boolean> {
  const taken = exportNow();
  if (!taken?.mayCopy) return false;
  try {
    await navigator.clipboard.writeText(taken.text);
  } catch {
    if (!isOnShow(taken)) {
      setStatus("Not copied: the record changed meanwhile.", true);
      return false;
    }
    showWholePreview();
    renderOutput();
    setStatus("Copy failed. Select the preview text and copy it.", true);
    return false;
  }
  const last = await rememberExport(taken, "clipboard");
  // It would seem to be about another record.
  if (!isOnShow(taken)) return true;
  // Not written again, so that the preview stays exactly what was copied.
  if (last && taken.scope === "all") showScope(taken, last, false, null);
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
      if (shown()?.mayCopy === false && !(event.target as Element).closest?.("input, textarea")) event.preventDefault();
    });
  }
}

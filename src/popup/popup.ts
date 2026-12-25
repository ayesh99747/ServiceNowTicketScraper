import { noNarrowing, type Narrowing, selectEntries, type Selection } from "../shared/activity-filter.ts";
import type { Place } from "../shared/instances.ts";
import { loadPins, savePins, selectPopulated } from "../shared/field-tools.ts";
import { buildExport, type ExportFormat, includedAttachments, includedEntries, includedFields, recordWarnings } from "../shared/export.ts";
import { renderJson } from "../shared/json.ts";
import { renderMarkdown } from "../shared/markdown.ts";
import { renderText } from "../shared/plain-text.ts";
import {
  defaultPreferences,
  loadPreferences,
  savePreferences,
  setAllSelected,
  setSelected,
  type TablePreferences,
} from "../shared/preferences.ts";
import { estimateTokens } from "../shared/tokens.ts";
import { addPresets, readPresetFile, writePresetFile } from "../shared/preset-files.ts";
import { applyPreset, capture, differs, loadPresets, type Preset, refresh, savePresets } from "../shared/presets.ts";
import { canLeaveIn, defaultRedaction, loadRedaction, noPolicy, type RedactionPolicy, withPolicy, type RedactionSettings, redactRecord, saveRedaction, saveSensitiveFields, suggestFields } from "../shared/redact.ts";
import { allPrompts, loadOutput, type OutputSettings, type Prompt, saveOutput, savePrompts } from "../shared/prompts.ts";
import type { ExtractedField, RecordSnapshot } from "../shared/types.ts";
import { renderActivity, setUpActivity } from "./activity-panel.ts";
import { setUpChats } from "./chat-bar.ts";
import { $, element } from "./dom.ts";
import { renderFieldList, setUpFieldList, showSelection } from "./field-list.ts";
import { renderLoading, setUpLoading } from "./load-panel.ts";
import { setUpOutput, showOutputSettings } from "./output-bar.ts";
import { bestReport, readStructure, watchPage, type PageState, type PageWatch } from "./page-connection.ts";
import { followWindow, handOverToPanel, inPanel, setUpPanelButtons } from "./panel.ts";
import { renderIntro, setUpIntro } from "./privacy-intro.ts";
import { renderPresets, setUpPresets } from "./preset-bar.ts";
import { findingsIn, hideValues, setUpRedaction, showFindings, showPreview, showRedactionSettings, showSuggestions, showSwitches, showWholePreview } from "./redaction-panel.ts";

let record: RecordSnapshot | null = null;
let prefs: TablePreferences | null = null;
let presets: Preset[] = [];
let redaction: RedactionSettings = defaultRedaction();
let sensitiveFields = new Set<string>();
/** What the organisation adds to both of those. */
let policy: RedactionPolicy = noPolicy();
/** Values the user chose to leave in this record. Held in memory only. */
let keptValues = new Set<string>();
/** What narrows the activity of this record. Held in memory only as well. */
let narrowing: Narrowing = noNarrowing();
let keptFor = "";
let documentId = "";
/** Host name of the page the record is on. */
let instance = "";
const place = (table: string): Place => ({ table, instance });
/** Names of the fields listed first on this table. */
let pinned = new Set<string>();
let output: OutputSettings = { format: "markdown", promptId: null };
let savedPrompts: Prompt[] = [];
/** Exactly what is shown and copied. */
let exported = "";
const boundary = crypto.randomUUID().slice(0, 8);
const RENDERERS: Record<ExportFormat, typeof renderMarkdown> = { markdown: renderMarkdown, text: renderText, json: renderJson };
let loadingRest = false;
let stoppedLoading: "cancelled" | "timed-out" | null = null;
let requestRest = () => {};
let cancelRest = () => {};
let openForm: (() => void) | null = null;
let lastState: PageState | null = null;

const activePreset = (current: TablePreferences) => presets.find(({ id }) => id === current.preset?.id) ?? null;
const showPresets = (current: TablePreferences) => renderPresets({ presets, active: activePreset(current), edited: !!current.preset?.edited });

/** Replaces the choices as a whole, unlike `update`, which follows a control the user just changed. */
function replaceChoices(next: TablePreferences): void {
  if (!record || !prefs) return;
  prefs = next;
  void savePreferences(place(record.table), next);
  renderRecord(record, next, true);
}

function update(change: (prefs: TablePreferences) => TablePreferences): void {
  if (!record || !prefs) return;
  prefs = change(prefs);
  const preset = activePreset(prefs);
  if (preset) prefs = { ...prefs, preset: { id: preset.id, edited: differs(prefs, preset, record.fields) } };
  void savePreferences(place(record.table), prefs);
  showPresets(prefs);
  showSelection(prefs);
  renderOutput();
}

function showMessage(title: string, body = "", action: "describe" | "open-form" | null = null): void {
  $("record").hidden = true;
  $("message").hidden = false;
  $("message-title").textContent = title;
  $("message-body").textContent = body;
  $("structure").hidden = action !== "describe";
  $("open-details").hidden = action !== "open-form";
}

function toggleSensitive(name: string): void {
  if (!record || !prefs) return;
  const next = new Set(sensitiveFields);
  if (!next.delete(name)) next.add(name);
  setSensitive(next);
}

function setSensitive(names: Set<string>): void {
  if (!record || !prefs) return;
  sensitiveFields = names;
  void saveSensitiveFields(place(record.table), sensitiveFields);
  renderFields(prefs, record.fields);
  renderOutput();
}

function togglePin(name: string): void {
  if (!record || !prefs) return;
  pinned = new Set(pinned);
  if (!pinned.delete(name)) pinned.add(name);
  void savePins(place(record.table), pinned);
  renderFields(prefs, record.fields);
}

function renderFields(current: TablePreferences, fields: ExtractedField[], fresh = false): void {
  const { enabled, kinds } = withPolicy(redaction, policy);
  const masked = record && enabled ? new Map(redact(record, redaction, sensitiveFields, policy, keptValues).record.fields.map(({ name, value }) => [name, value])) : null;
  const sensitive = enabled && kinds.sensitive ? new Set([...sensitiveFields, ...policy.sensitiveFields]) : null;
  renderFieldList({ fields, prefs: current, pinned, sensitive, masked, locked: policy.sensitiveFields }, fresh);
}

/** Repeats the last result while nothing it depends on was replaced. None of it is ever changed in place. */
function rememberLast<A extends unknown[], R>(work: (...args: A) => R): (...args: A) => R {
  let last: { args: A; result: R } | null = null;
  return (...args) => {
    if (!last?.args.every((arg, i) => arg === args[i])) last = { args, result: work(...args) };
    return last!.result;
  };
}
/** Goes through every field and entry, so a choice that only affects what is exported must not repeat it. */
const redact = rememberLast((of: RecordSnapshot, settings: RedactionSettings, marked: Set<string>, added: RedactionPolicy, kept: Set<string>) =>
  redactRecord(of, withPolicy(settings, added), new Set([...marked, ...added.sensitiveFields]), canLeaveIn(added) ? kept : new Set()),
);

function renderOutput(): void {
  if (!record || !prefs) return;
  const redacted = redact(record, redaction, sensitiveFields, policy, keptValues);
  const { enabled, kinds, suggestions } = withPolicy(redaction, policy);
  const now = new Date();
  // Redaction keeps the entries in their places, so what is chosen on the original holds for the copy.
  const selection = selectEntries(record, prefs, narrowing, now);
  const context = { now, boundary, selection };
  const build = (replaced: number) => buildExport(redacted.record, prefs!, { ...context, redacted: enabled ? replaced : null });
  const render = RENDERERS[output.format];
  // The count goes into the export, and is only known once it has been written.
  const draft = build(0);
  const findings = redacted.findings.length ? findingsIn(render(draft), draft, redacted.findings) : [];
  const replaced = findings.filter(({ finding }) => !finding.kept).length;
  exported = render(replaced ? build(replaced) : draft, allPrompts(savedPrompts).find(({ id }) => id === output.promptId)?.text);
  showPreview(exported, findings.map(({ finding }) => finding));
  showFindings(findings, policy);
  showSuggestions(enabled && kinds.sensitive ? suggestFields(record.fields, suggestions, new Set([...sensitiveFields, ...policy.sensitiveFields])) : []);
  const chosen = includedFields(record, prefs).length;
  const entries = selection.chosen.size;
  $("field-count").textContent = `${chosen} of ${record.fields.length} fields`;
  $("size").textContent = `${exported.length.toLocaleString()} characters, ~${estimateTokens(exported).toLocaleString()} tokens, ${entries} activity ${entries === 1 ? "entry" : "entries"}${enabled ? `, ${replaced} ${replaced === 1 ? "value" : "values"} redacted` : ""}`;
  $("status").textContent = "";
  renderNotice(record, prefs);
  renderPrivacy(chosen, record, prefs, selection);
  renderIntro({ privacy: prefs.privacy, redaction: enabled, enforced: policy.enforced });
  renderActivity({ activity: record.activity, shown: redacted.record.activity.entries, prefs, narrowing, selection });
}

/** Says what a privacy-mode export still holds, since nothing can check free text for the user. */
function renderPrivacy(chosen: number, current: RecordSnapshot, choices: TablePreferences, selection: Selection): void {
  const summary = $("privacy-summary");
  summary.hidden = !choices.privacy;
  const entries = includedEntries(current, choices, selection);
  const kinds = (["comment", "work_note", "email"] as const)
    .map((kind) => ({ kind, count: entries.filter((entry) => entry.kind === kind).length }))
    .filter(({ count }) => count)
    .map(({ kind, count }) => `${count} ${{ comment: "comment", work_note: "work note", email: "email" }[kind]}${count === 1 ? "" : "s"}`);
  const files = includedAttachments(current, choices).length;
  const still = [`${chosen} selected ${chosen === 1 ? "field" : "fields"}`, ...kinds, ...(files ? [`${files} attachment ${files === 1 ? "name" : "names"}`] : [])];
  const text = `Still included: ${new Intl.ListFormat("en").format(still)}.${kinds.length ? " Their full text, authors and dates are copied, and can mention names or values you left out." : ""}`;
  if (summary.textContent !== text) summary.textContent = text;
}

function renderNotice(current: RecordSnapshot, choices: TablePreferences): void {
  const warnings = [...recordWarnings(current, choices), ...current.activity.warnings];
  const more = !!current.activity.unread || (!!current.activity.listing?.windowed && !current.activity.listing.reachedEnd) || current.fields.some((field) => field.unread);
  // While loading, the warnings would only count down what the progress already shows.
  $("notice").hidden = loadingRest || (!warnings.length && !more);
  $("open-details-notice").hidden = !openForm;
  $("warnings").replaceChildren(...warnings.map((warning) => element("li", warning)));
  renderLoading({ record: current, loading: loadingRest, stopped: stoppedLoading, more });
}

function renderRecord(next: RecordSnapshot, current: TablePreferences, fresh = false): void {
  // Two unsaved records can look the same, so the page itself counts too.
  const identity = JSON.stringify([documentId, next.table, next.url || next.draftKey || next.displayValue]);
  if (identity !== keptFor) {
    keptValues = new Set();
    narrowing = noNarrowing();
    hideValues();
  }
  keptFor = identity;
  $("message").hidden = true;
  $("record").hidden = false;
  $<HTMLButtonElement>("copy").disabled = false;
  $<HTMLInputElement>("privacy").checked = current.privacy;
  $("title").textContent = next.displayValue || next.tableLabel;
  $("table").textContent = next.displayValue ? next.tableLabel : "";

  showPresets(current);
  renderFields(current, next.fields, fresh);
  $<HTMLInputElement>("include-empty").checked = current.includeEmpty;
  $<HTMLInputElement>("include-link").checked = current.includeLink;
  $<HTMLInputElement>("include-attachments").checked = current.attachments;
  $("attachments-label").textContent = `Attachment names: ${next.attachments?.length || "none shown on the page"}`;
  renderOutput();
}

async function onPageChange(state: PageState): Promise<void> {
  access = state.kind !== "no-access";
  if (state.kind === "no-access") {
    record = null;
    if (inPanel) showMessage("Click the extension's icon to read this tab", "Open a ServiceNow record, then click the icon in Chrome's toolbar. The extension can only read a tab after you do.");
    else showMessage("This page can't be read", "Open a ServiceNow record in this tab, then click the extension again.");
    return;
  }
  const best = bestReport(state.reports);
  const next = best?.snapshot ?? null;
  loadingRest = best?.loadingRest ?? false;
  stoppedLoading = best?.stoppedLoading ?? null;
  documentId = best?.documentId ?? "";
  requestRest = state.loadRest;
  cancelRest = state.cancelLoad;
  openForm = state.openForm;
  lastState = state;
  const changedTable = next?.table !== record?.table || (!!best && best.instance !== instance);
  instance = best?.instance ?? "";
  record = next;
  if (!next) {
    if (openForm) {
      showMessage("The record's fields are on another tab", "This tab only shows a summary. Open the Details tab to read the whole record.", "open-form");
      return;
    }
    const hint = state.reports.find((report) => report.hint)?.hint;
    showMessage("No record found on this page", hint ?? "Open a single record, such as an incident. If it is still loading, it will appear here when it is ready.", "describe");
    return;
  }
  let fresh = false;
  if (changedTable || !prefs) {
    // What is shown is still the last record's, so it must not be copied while the choices load.
    prefs = null;
    exported = "";
    $<HTMLButtonElement>("copy").disabled = true;
    if (changedTable) showMessage("Reading the page…");
    const from = instance;
    const at = place(next.table);
    const stored = await loadPreferences(at);
    const saved = await loadPresets(at, stored.preset?.id);
    const protection = await loadRedaction(at);
    const pins = await loadPins(at);
    await outputReady;
    await introReady;
    // A newer report may have arrived while loading. It rendered nothing, so carry on with it.
    if ((record as RecordSnapshot | null)?.table !== next.table || instance !== from) return;
    if (!prefs) {
      presets = saved;
      redaction = protection.settings;
      sensitiveFields = protection.sensitiveFields;
      policy = protection.policy;
      pinned = pins;
      showRedactionSettings(redaction, policy);
      prefs = refresh(stored, saved);
      fresh = true;
    }
  }
  renderRecord(record ?? next, prefs, fresh);
}

async function copy(): Promise<boolean> {
  if (!record || !prefs) return false;
  renderOutput(); // For the time of the export.
  const status = $("status");
  try {
    await navigator.clipboard.writeText(exported);
    status.textContent = "Copied to clipboard";
    return true;
  } catch {
    showWholePreview();
    renderOutput();
    status.textContent = "Copy failed. Select the preview text and copy it.";
    return false;
  }
}

async function copyStructure(tabId: number): Promise<void> {
  const status = $("structure-status");
  try {
    await navigator.clipboard.writeText(await readStructure(tabId));
    status.textContent = "Copied to clipboard";
  } catch {
    status.textContent = "Copy failed. Reload the page and try again.";
  }
}

function changeRedaction(change: (settings: RedactionSettings) => RedactionSettings): void {
  redaction = change(redaction);
  void saveRedaction(redaction);
  showSwitches(redaction, policy);
  if (!record || !prefs) return;
  renderFields(prefs, record.fields);
  renderOutput();
}

setUpRedaction({
  change: changeRedaction,
  keep(key, kept) {
    keptValues = new Set(keptValues);
    if (kept) keptValues.add(key);
    else keptValues.delete(key);
    if (record && prefs) renderFields(prefs, record.fields);
    renderOutput();
  },
  markSensitive: (names) => setSensitive(new Set([...sensitiveFields, ...names])),
  redraw: renderOutput,
});

setUpPresets({
  choose(id) {
    narrowing = noNarrowing();
    const preset = presets.find((candidate) => candidate.id === id);
    if (preset) replaceChoices(applyPreset(preset));
    else replaceChoices(defaultPreferences());
  },
  async create(name) {
    if (!record || !prefs) return;
    const preset = { id: crypto.randomUUID(), name, ...capture(prefs, record.fields) };
    presets = await savePresets(place(record.table), [...presets, preset]);
    replaceChoices(applyPreset(preset));
  },
  async update() {
    const current = prefs && activePreset(prefs);
    if (!record || !prefs || !current) return;
    const preset = { ...current, ...capture(prefs, record.fields) };
    presets = await savePresets(place(record.table), presets.map((other) => (other.id === preset.id ? preset : other)));
    replaceChoices(applyPreset(preset));
  },
  async rename(name) {
    if (!record || !prefs) return;
    const id = prefs.preset?.id;
    presets = await savePresets(place(record.table), presets.map((preset) => (preset.id === id ? { ...preset, name } : preset)));
    showPresets(prefs);
  },
  async remove() {
    if (!record || !prefs) return;
    const id = prefs.preset?.id;
    presets = await savePresets(place(record.table), presets.filter((preset) => preset.id !== id));
    replaceChoices(defaultPreferences());
  },
  exportFile() {
    if (!record) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([writePresetFile(record.table, presets.filter(({ managed }) => !managed))], { type: "application/json" }));
    link.download = `${record.table}-presets.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  },
  async importFile(text) {
    let here = 0;
    let elsewhere = 0;
    const target = instance; // The user may move on while this runs.
    for (const [table, incoming] of Map.groupBy(readPresetFile(text), (preset) => preset.table)) {
      const existing = await loadPresets({ table, instance: target });
      const saved = await savePresets({ table, instance: target }, addPresets(existing, incoming));
      const added = saved.length - existing.length;
      if (table !== record?.table) elsewhere += added;
      else {
        here = added;
        presets = saved;
        if (prefs) showPresets(prefs);
      }
    }
    if (!here && !elsewhere) return "You already have these presets.";
    const others = `${elsewhere} for other tables`;
    return here ? `Imported ${here}${elsewhere ? `, and ${others}` : ""}` : `Imported ${others}`;
  },
});

const readOutput = () =>
  loadOutput().then(({ settings, saved }) => {
    output = settings;
    savedPrompts = saved;
    showOutputSettings({ settings, saved });
  });
let outputReady = readOutput();

function reloadSettings(): void {
  outputReady = readOutput();
  if (!record || !lastState) return;
  prefs = null;
  void onPageChange(lastState);
}

function changeOutput(settings: Partial<OutputSettings>): void {
  output = { ...output, ...settings };
  void saveOutput(output);
  showOutputSettings({ settings: output, saved: savedPrompts });
  renderOutput();
}

setUpOutput({
  change: changeOutput,
  save(prompt) {
    savedPrompts = [...savedPrompts.filter(({ id }) => id !== prompt.id), prompt];
    void savePrompts(savedPrompts);
    changeOutput({ promptId: prompt.id });
  },
  remove(removed) {
    savedPrompts = savedPrompts.filter(({ id }) => id !== removed);
    void savePrompts(savedPrompts);
    changeOutput({ promptId: allPrompts(savedPrompts).some(({ id }) => id === removed) ? removed : null });
  },
});

setUpActivity({
  includeKind: (kind, on) => update((p) => ({ ...p, activity: { ...p.activity, [kind]: on } })),
  filter: (change) => update((p) => ({ ...p, activityFilter: { ...p.activityFilter, ...change } })),
  narrow(change) {
    narrowing = { ...narrowing, ...change };
    renderOutput();
  },
});

setUpFieldList({
  select: (names, on) => update((p) => names.reduce((next, name) => setSelected(next, name, on), p)),
  selectAll: (on) => update((p) => setAllSelected(p, on)),
  selectPopulated: (fields) => update((p) => selectPopulated(p, fields)),
  togglePin,
  toggleSensitive,
});

$<HTMLInputElement>("include-empty").addEventListener("change", (event) => {
  const includeEmpty = (event.target as HTMLInputElement).checked;
  update((p) => ({ ...p, includeEmpty }));
});
$<HTMLInputElement>("include-link").addEventListener("change", (event) => {
  const includeLink = (event.target as HTMLInputElement).checked;
  update((p) => ({ ...p, includeLink }));
});
const setPrivacy = (privacy: boolean) => {
  update((p) => ({ ...p, privacy }));
  $<HTMLInputElement>("privacy").checked = privacy;
};
$<HTMLInputElement>("privacy").addEventListener("change", (event) => {
  setPrivacy((event.target as HTMLInputElement).checked);
});
const introReady = setUpIntro({ privacy: setPrivacy, redaction: (enabled) => changeRedaction((s) => ({ ...s, enabled })) });
$<HTMLInputElement>("include-attachments").addEventListener("change", (event) => {
  const attachments = (event.target as HTMLInputElement).checked;
  update((p) => ({ ...p, attachments }));
});
document.addEventListener("keydown", async (event) => {
  if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.repeat || !record || !prefs) return;
  if ((event.target as Element).closest("form")) return; // An unsaved name or prompt would be lost.
  event.preventDefault();
  if ((await copy()) && !inPanel) window.close();
});
setUpLoading(() => requestRest(), () => cancelRest());
for (const id of ["open-details", "open-details-notice"]) $(id).addEventListener("click", () => openForm?.());
setUpChats(
  () => {
    if (!record || !prefs) return null;
    renderOutput(); // For the time of the export.
    return exported;
  },
  (message) => ($("status").textContent = message),
);
$("copy").addEventListener("click", () => void copy());

let watched: { tabId: number; page: PageWatch } | null = null;
let access = true;

function watch(tabId: number): void {
  if (watched?.tabId === tabId) return;
  watched?.page.stop();
  record = null;
  keptValues = new Set();
  narrowing = noNarrowing();
  keptFor = "";
  access = true;
  showMessage("Reading the page…");
  $("structure-status").textContent = "";
  watched = { tabId, page: watchPage(tabId, (state) => void onPageChange(state)) };
}

$("copy-structure").addEventListener("click", () => watched && void copyStructure(watched.tabId));

async function start(): Promise<void> {
  document.documentElement.classList.toggle("panel", inPanel);
  const { id: windowId } = await chrome.windows.getCurrent();
  if (windowId === undefined) return showMessage("This page can't be read");
  if (!inPanel && (await handOverToPanel(windowId))) return window.close();
  setUpPanelButtons(windowId);
  if (inPanel) {
    followWindow(windowId, {
      show: watch,
      accessMayHaveChanged(tabId) {
        // A page being read is left alone, because starting over would forget what "Load the rest" found.
        if (watched?.tabId === tabId && (!access || watched.page.isWaiting())) watched.page.rescan();
      },
    });
    // Another window's panel may change the same settings. Saving over them from old copies would lose them.
    chrome.storage.local.onChanged.addListener(() => {
      if (!document.hasFocus()) reloadSettings();
    });
  }
  const [tab] = await chrome.tabs.query({ active: true, windowId });
  if (tab?.id === undefined) showMessage("This page can't be read");
  else watch(tab.id);
}
// An organisation can change its policy at any time, and one that enforces redaction should not wait.
chrome.storage.managed.onChanged?.addListener(reloadSettings);
void start();

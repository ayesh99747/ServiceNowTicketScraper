import { includedEntries, includedFields, recordWarnings, renderMarkdown } from "../shared/markdown.ts";
import {
  defaultPreferences,
  includesActivity,
  isSelected,
  isWithheldByPrivacy,
  loadPreferences,
  savePreferences,
  setAllSelected,
  setSelected,
  type TablePreferences,
} from "../shared/preferences.ts";
import { applyPreset, capture, differs, loadPresets, type Preset, refresh, savePresets } from "../shared/presets.ts";
import { defaultRedaction, loadRedaction, REDACTION_NOTE, type RedactionSettings, redactRecord, saveRedaction, saveSensitiveFields } from "../shared/redact.ts";
import type { ActivityKind, ExtractedField, RecordSnapshot } from "../shared/types.ts";
import { bestReport, readStructure, watchPage, type PageState } from "./page-connection.ts";
import { renderPresets, setUpPresets } from "./preset-bar.ts";
import { findingsIn, setUpRedaction, showFindings, showPreview, showRedactionSettings } from "./redaction-panel.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const ACTIVITY_NAMES: Record<ActivityKind, string> = {
  comment: "Comments (customer-facing)",
  work_note: "Work notes (internal)",
  field_change: "Field changes",
  email: "Emails",
  other: "Other activity",
};

let record: RecordSnapshot | null = null;
let prefs: TablePreferences | null = null;
let presets: Preset[] = [];
let redaction: RedactionSettings = defaultRedaction();
let sensitiveFields = new Set<string>();
/** Values the user chose to leave in this record. Held in memory only. */
let keptValues = new Set<string>();
let keptFor = "";
let markdown = "";
let renderedFields = "";
let loadingRest = false;
let requestRest = () => {};
let openForm: (() => void) | null = null;

function element(tag: string, text = "", className = ""): HTMLElement {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
}

function choice(label: string, checked: boolean, onToggle: (checked: boolean) => void): HTMLLabelElement {
  const row = element("label", "", "choice") as HTMLLabelElement;
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = checked;
  box.addEventListener("change", () => onToggle(box.checked));
  row.append(box, element("span", label));
  return row;
}

const activePreset = (current: TablePreferences) => presets.find(({ id }) => id === current.preset?.id) ?? null;
const showPresets = (current: TablePreferences) => renderPresets({ presets, active: activePreset(current), edited: !!current.preset?.edited });

/** Replaces the choices as a whole, unlike `update`, which follows a control the user just changed. */
function replaceChoices(next: TablePreferences): void {
  if (!record) return;
  prefs = next;
  void savePreferences(record.table, next);
  renderedFields = "";
  renderRecord(record, next);
}

function update(change: (prefs: TablePreferences) => TablePreferences): void {
  if (!record || !prefs) return;
  prefs = change(prefs);
  const preset = activePreset(prefs);
  if (preset) prefs = { ...prefs, preset: { id: preset.id, edited: differs(prefs, preset, record.fields) } };
  void savePreferences(record.table, prefs);
  showPresets(prefs);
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
  sensitiveFields = new Set(sensitiveFields);
  if (!sensitiveFields.delete(name)) sensitiveFields.add(name);
  void saveSensitiveFields(record.table, sensitiveFields);
  renderFields(prefs, record.fields);
  $("fields").querySelector<HTMLElement>(`[data-field="${CSS.escape(name)}"] .mark`)?.focus();
  renderOutput();
}

function fieldChoice(field: ExtractedField, current: TablePreferences): HTMLElement {
  const row = choice(field.label, isSelected(current, field.name), (on) => update((p) => setSelected(p, field.name, on)));
  row.dataset.field = field.name;
  row.title = field.name;
  if (redaction.enabled && redaction.kinds.sensitive) {
    const marked = sensitiveFields.has(field.name);
    const button = element("button", marked ? "Sensitive" : "Mark sensitive", "mark") as HTMLButtonElement;
    button.type = "button";
    button.setAttribute("aria-pressed", String(marked));
    button.setAttribute("aria-label", `${field.label}: ${marked ? "sensitive" : "mark sensitive"}`);
    button.addEventListener("click", () => toggleSensitive(field.name));
    row.append(button);
  }
  row.append(element("span", field.value.replace(/\s+/g, " ").slice(0, 120) || (field.unread ? "Not loaded" : "Empty"), "value"));
  return row;
}

/** Rebuilds the checklist, but only when fields changed, so live updates do not disturb the user. */
function renderFields(current: TablePreferences, fields: ExtractedField[]): void {
  const key = JSON.stringify([fields, redaction.enabled && redaction.kinds.sensitive && [...sensitiveFields]]);
  if (key === renderedFields) return;
  renderedFields = key;

  const scrolled = $("choices").scrollTop;
  const focused = document.activeElement?.closest<HTMLElement>("[data-field]")?.dataset.field;
  const groups = Map.groupBy(fields, (field) => field.section);
  $("fields").replaceChildren(
    ...[...groups].map(([section, members]) => {
      const group = element("fieldset");
      group.append(element("legend", section), ...members.map((field) => fieldChoice(field, current)));
      return group;
    }),
  );
  $("choices").scrollTop = scrolled;
  if (focused) $("fields").querySelector<HTMLElement>(`[data-field="${CSS.escape(focused)}"] input`)?.focus();
}

function renderActivity(current: TablePreferences, { activity }: RecordSnapshot): void {
  const group = $("activity");
  const kinds = (Object.keys(ACTIVITY_NAMES) as ActivityKind[])
    .map((kind) => ({ kind, count: activity.entries.filter((entry) => entry.kind === kind).length }))
    .filter(({ kind, count }) => count || kind === "comment" || kind === "work_note");
  group.hidden = !activity.present;
  const focused = document.activeElement?.closest<HTMLElement>("[data-kind]")?.dataset.kind;
  group.replaceChildren(
    element("legend", "Activity"),
    ...kinds.map(({ kind, count }) => {
      const withheld = isWithheldByPrivacy(current, kind);
      const row = choice(`${ACTIVITY_NAMES[kind]}: ${count}${withheld ? " (left out by privacy mode)" : ""}`, includesActivity(current, kind), (on) =>
        update((p) => ({ ...p, activity: { ...p.activity, [kind]: on } })),
      );
      row.querySelector("input")!.disabled = withheld;
      row.dataset.kind = kind;
      return row;
    }),
  );
  if (focused) group.querySelector<HTMLElement>(`[data-kind="${focused}"] input`)?.focus();
}

function renderOutput(): void {
  if (!record || !prefs) return;
  const redacted = redactRecord(record, redaction, sensitiveFields, keptValues);
  markdown = renderMarkdown(redacted.record, prefs);
  const findings = findingsIn(markdown, redacted.findings);
  const replaced = findings.filter(({ finding }) => !finding.kept).length;
  if (replaced) markdown = renderMarkdown(redacted.record, prefs, [REDACTION_NOTE]);
  showPreview(markdown, findings.map(({ finding }) => finding));
  showFindings(findings);
  const chosen = includedFields(record, prefs).length;
  const entries = includedEntries(record, prefs).length;
  $("field-count").textContent = `${chosen} of ${record.fields.length} fields`;
  $("size").textContent = `${markdown.length.toLocaleString()} characters, ${entries} activity ${entries === 1 ? "entry" : "entries"}${redaction.enabled ? `, ${replaced} ${replaced === 1 ? "value" : "values"} redacted` : ""}`;
  $("status").textContent = "";
  renderNotice(record, prefs);
  renderPrivacy(chosen, record, prefs);
}

/** Says what a privacy-mode export still holds, since nothing can check free text for the user. */
function renderPrivacy(chosen: number, current: RecordSnapshot, choices: TablePreferences): void {
  const summary = $("privacy-summary");
  summary.hidden = !choices.privacy;
  const entries = includedEntries(current, choices);
  const kinds = (["comment", "work_note", "email"] as const)
    .map((kind) => ({ kind, count: entries.filter((entry) => entry.kind === kind).length }))
    .filter(({ count }) => count)
    .map(({ kind, count }) => `${count} ${{ comment: "comment", work_note: "work note", email: "email" }[kind]}${count === 1 ? "" : "s"}`);
  const still = [`${chosen} selected ${chosen === 1 ? "field" : "fields"}`, ...kinds];
  const text = `Still included: ${new Intl.ListFormat("en").format(still)}.${kinds.length ? " Their full text, authors and dates are copied, and can mention names or values you left out." : ""}`;
  if (summary.textContent !== text) summary.textContent = text;
}

function renderNotice(current: RecordSnapshot, choices: TablePreferences): void {
  const warnings = [...recordWarnings(current, choices), ...current.activity.warnings];
  const more = current.activity.unread > 0 || (current.activity.listing?.windowed && !current.activity.listing.reachedEnd) || current.fields.some((field) => field.unread);
  $("notice").hidden = !warnings.length && !more;
  $("open-details-notice").hidden = !openForm;
  $("warnings").replaceChildren(...warnings.map((warning) => element("li", warning)));
  const button = $<HTMLButtonElement>("load-rest");
  button.hidden = !more && !loadingRest;
  button.disabled = loadingRest;
  button.textContent = loadingRest ? "Loading…" : "Load the rest";
}

function renderRecord(next: RecordSnapshot, current: TablePreferences): void {
  const identity = `${next.table} ${next.url || next.displayValue}`;
  if (identity !== keptFor) keptValues = new Set();
  keptFor = identity;
  $("message").hidden = true;
  $("record").hidden = false;
  $<HTMLInputElement>("privacy").checked = current.privacy;
  $("title").textContent = next.displayValue || next.tableLabel;
  $("table").textContent = next.displayValue ? next.tableLabel : "";

  showPresets(current);
  renderFields(current, next.fields);
  renderActivity(current, next);
  $<HTMLInputElement>("include-empty").checked = current.includeEmpty;
  $<HTMLInputElement>("include-link").checked = current.includeLink;
  renderOutput();
}

async function onPageChange(state: PageState): Promise<void> {
  if (state.kind === "no-access") {
    record = null;
    showMessage("This page can't be read", "Open a ServiceNow record in this tab, then click the extension again.");
    return;
  }
  const best = bestReport(state.reports);
  const next = best?.snapshot ?? null;
  loadingRest = best?.loadingRest ?? false;
  requestRest = state.loadRest;
  openForm = state.openForm;
  const changedTable = next?.table !== record?.table;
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
  if (changedTable || !prefs) {
    prefs = null;
    renderedFields = "";
    const stored = await loadPreferences(next.table);
    const saved = await loadPresets(next.table, stored.preset?.id);
    const protection = await loadRedaction(next.table);
    // A newer report may have arrived while loading. It rendered nothing, so carry on with it.
    if ((record as RecordSnapshot | null)?.table !== next.table) return;
    if (!prefs) {
      presets = saved;
      redaction = protection.settings;
      sensitiveFields = protection.sensitiveFields;
      showRedactionSettings(redaction);
      prefs = refresh(stored, saved);
    }
  }
  renderRecord(record ?? next, prefs);
}

async function copy(): Promise<void> {
  const status = $("status");
  try {
    await navigator.clipboard.writeText(markdown);
    status.textContent = "Copied to clipboard";
  } catch {
    status.textContent = "Copy failed. Select the preview text and copy it.";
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

function selectAll(selected: boolean): void {
  update((p) => setAllSelected(p, selected));
  for (const box of $("fields").querySelectorAll("input")) box.checked = selected;
}

setUpRedaction({
  change(change) {
    redaction = change(redaction);
    void saveRedaction(redaction);
    if (!record || !prefs) return;
    renderFields(prefs, record.fields);
    renderOutput();
  },
  keep(key, kept) {
    keptValues = new Set(keptValues);
    if (kept) keptValues.add(key);
    else keptValues.delete(key);
    renderOutput();
  },
});

setUpPresets({
  choose(id) {
    const preset = presets.find((candidate) => candidate.id === id);
    if (preset) replaceChoices(applyPreset(preset));
    else replaceChoices(defaultPreferences());
  },
  async create(name) {
    if (!record || !prefs) return;
    const preset = { id: crypto.randomUUID(), name, ...capture(prefs, record.fields, activePreset(prefs) ?? undefined) };
    presets = await savePresets(record.table, [...presets, preset]);
    replaceChoices(applyPreset(preset));
  },
  async update() {
    const current = prefs && activePreset(prefs);
    if (!record || !prefs || !current) return;
    const preset = { ...current, ...capture(prefs, record.fields, current) };
    presets = await savePresets(record.table, presets.map((other) => (other.id === preset.id ? preset : other)));
    replaceChoices(applyPreset(preset));
  },
  async rename(name) {
    if (!record || !prefs) return;
    const id = prefs.preset?.id;
    presets = await savePresets(record.table, presets.map((preset) => (preset.id === id ? { ...preset, name } : preset)));
    showPresets(prefs);
  },
  async remove() {
    if (!record || !prefs) return;
    const id = prefs.preset?.id;
    presets = await savePresets(record.table, presets.filter((preset) => preset.id !== id));
    replaceChoices(defaultPreferences());
  },
});

$("select-all").addEventListener("click", () => selectAll(true));
$("deselect-all").addEventListener("click", () => selectAll(false));
$<HTMLInputElement>("include-empty").addEventListener("change", (event) => {
  const includeEmpty = (event.target as HTMLInputElement).checked;
  update((p) => ({ ...p, includeEmpty }));
});
$<HTMLInputElement>("include-link").addEventListener("change", (event) => {
  const includeLink = (event.target as HTMLInputElement).checked;
  update((p) => ({ ...p, includeLink }));
});
$<HTMLInputElement>("privacy").addEventListener("change", (event) => {
  const privacy = (event.target as HTMLInputElement).checked;
  update((p) => ({ ...p, privacy }));
  if (record && prefs) renderActivity(prefs, record);
});
$("load-rest").addEventListener("click", () => requestRest());
for (const id of ["open-details", "open-details-notice"]) $(id).addEventListener("click", () => openForm?.());
$("copy").addEventListener("click", () => void copy());

void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
  if (tab?.id === undefined) showMessage("This page can't be read");
  else {
    const { id } = tab;
    $("copy-structure").addEventListener("click", () => void copyStructure(id));
    watchPage(id, (state) => void onPageChange(state));
  }
});

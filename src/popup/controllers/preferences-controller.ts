import { savePins, selectPopulated } from "../../shared/field-tools.ts";
import type { Place } from "../../shared/instances.ts";
import { savePreferences, setAllSelected, setSelected, type TablePreferences } from "../../shared/preferences.ts";
import { differs, type Preset } from "../../shared/presets.ts";
import { defaultRedaction, type RedactionSettings, saveRedaction, saveSensitiveFields, withPolicy } from "../../shared/privacy/redact.ts";
import { clearActivity, setUpActivity } from "../components/activity-panel.ts";
import { $ } from "../dom.ts";
import { renderOutput } from "./export-controller.ts";
import { clearFieldList, renderFieldList, setUpFieldList, showSelection } from "../components/field-list.ts";
import { renderPresets } from "../components/preset-bar.ts";
import { setUpIntro } from "../components/privacy-intro.ts";
import { keepSaved } from "../problems.ts";
import { type Current, session } from "../session/record-session.ts";
import { clearOutput, setUpRedaction, showSwitches } from "../components/redaction-panel.ts";
import { isCollecting, showPart } from "../view.ts";

/** Applies and saves what the user chooses for the record's table: fields, options, activity and redaction. */

const about = (what: string, { table, instance }: Place) => JSON.stringify([what, instance, table]);

export const activePreset = ({ presets, prefs }: Current): Preset | null => presets.find(({ id }) => id === prefs.preset?.id) ?? null;

export function showPresets(): void {
  const { current } = session;
  if (current) renderPresets({ presets: current.presets, active: activePreset(current), edited: !!current.prefs.preset?.edited });
}

/** With the heading, which is the value of a field too. Both are masked while redaction is on. */
function renderFields(fresh = false): void {
  const { current } = session;
  if (!current) return;
  const { record, prefs, pinned, sensitiveFields, policy } = current;
  const { enabled, kinds } = withPolicy(current.redaction, policy);
  const shown = session.redacted(current).record;
  $("title").textContent = shown.displayValue || shown.tableLabel;
  $("table").textContent = shown.displayValue ? shown.tableLabel : "";
  const masked = enabled ? new Map(shown.fields.map(({ name, value }) => [name, value])) : null;
  const sensitive = enabled && kinds.sensitive ? new Set([...sensitiveFields, ...policy.sensitiveFields]) : null;
  renderFieldList({ fields: record.fields, prefs, pinned, sensitive, masked, locked: policy.sensitiveFields }, fresh);
}

/** Leaves nothing of the last record behind when there is no other to take its place. */
export function clearRecord(): void {
  $("title").textContent = "";
  $("table").textContent = "";
  $("warnings").replaceChildren();
  clearFieldList();
  clearActivity();
  clearOutput();
  session.snapshot = null;
  if (isCollecting()) renderOutput(); // It has the preview for now.
}

/** `fresh` when the choices were replaced as a whole. */
export function renderRecord(fresh = false): void {
  const { current } = session;
  if (!current) return;
  const { record, prefs } = current;
  showPart("record");

  showPresets();
  renderFields(fresh);
  $<HTMLInputElement>("privacy").checked = prefs.privacy;
  $<HTMLInputElement>("include-empty").checked = prefs.includeEmpty;
  $<HTMLInputElement>("include-link").checked = prefs.includeLink;
  $<HTMLInputElement>("include-attachments").checked = prefs.attachments;
  $("attachments-label").textContent = `Attachment names: ${record.attachments?.length || "none shown on the page"}`;
  renderOutput();
}

/** Replaces the choices as a whole, unlike `update`, which follows a control the user just changed. */
export function replaceChoices(prefs: TablePreferences): void {
  const { current } = session;
  if (!current) return;
  session.change({ prefs });
  keepSaved(about("choices", current.place), () => savePreferences(current.place, prefs));
  renderRecord(true);
}

function update(change: (prefs: TablePreferences) => TablePreferences): void {
  const { current } = session;
  if (!current) return;
  let prefs = change(current.prefs);
  const preset = activePreset({ ...current, prefs });
  if (preset) prefs = { ...prefs, preset: { id: preset.id, edited: differs(prefs, preset, current.record.fields) } };
  session.change({ prefs });
  keepSaved(about("choices", current.place), () => savePreferences(current.place, prefs));
  showPresets();
  showSelection(prefs);
  renderOutput();
}

const toggled = (names: ReadonlySet<string>, name: string): Set<string> => {
  const next = new Set(names);
  if (!next.delete(name)) next.add(name);
  return next;
};

function togglePin(name: string): void {
  const { current } = session;
  if (!current) return;
  const pinned = toggled(current.pinned, name);
  session.change({ pinned });
  keepSaved(about("pins", current.place), () => savePins(current.place, pinned));
  renderFields();
}

function changeSensitive(change: (names: ReadonlySet<string>) => Set<string>): void {
  const { current } = session;
  if (!current) return;
  const sensitiveFields = change(current.sensitiveFields);
  session.change({ sensitiveFields });
  keepSaved(about("sensitive", current.place), () => saveSensitiveFields(current.place, sensitiveFields));
  renderFields();
  renderOutput();
}

function changeRedaction(change: (settings: RedactionSettings) => RedactionSettings): void {
  const { current } = session;
  if (!current) return;
  const redaction = change(current.redaction);
  session.change({ redaction });
  keepSaved("redaction", () => saveRedaction(redaction));
  showSwitches(redaction, current.policy);
  renderFields();
  renderOutput();
}

const setPrivacy = (privacy: boolean) => {
  update((p) => ({ ...p, privacy }));
  $<HTMLInputElement>("privacy").checked = privacy;
};

/** What an organisation requires before a record is opened in a chat. */
export function turnOnRequired({ redaction, privacy }: { redaction: boolean; privacy: boolean }): void {
  if (redaction) changeRedaction((settings) => ({ ...settings, enabled: true, kinds: defaultRedaction().kinds }));
  if (privacy) setPrivacy(true);
}

function onToggle(id: string, apply: (on: boolean) => void): void {
  $<HTMLInputElement>(id).addEventListener("change", (event) => apply((event.target as HTMLInputElement).checked));
}

/** Resolves once everything it shows has been read. */
export function setUpPreferences(): Promise<void> {
  onToggle("include-empty", (includeEmpty) => update((p) => ({ ...p, includeEmpty })));
  onToggle("include-link", (includeLink) => update((p) => ({ ...p, includeLink })));
  onToggle("include-attachments", (attachments) => update((p) => ({ ...p, attachments })));
  onToggle("privacy", setPrivacy);
  setUpFieldList({
    select: (names, on) => update((p) => names.reduce((next, name) => setSelected(next, name, on), p)),
    selectAll: (on) => update((p) => setAllSelected(p, on)),
    selectPopulated: (fields) => update((p) => selectPopulated(p, fields)),
    togglePin,
    toggleSensitive: (name) => changeSensitive((names) => toggled(names, name)),
  });
  setUpActivity({
    includeKind: (kind, on) => update((p) => ({ ...p, activity: { ...p.activity, [kind]: on } })),
    filter: (change) => update((p) => ({ ...p, activityFilter: { ...p.activityFilter, ...change } })),
    narrow(change) {
      session.narrow(change);
      renderOutput();
    },
  });
  setUpRedaction({
    change: changeRedaction,
    keep(key, kept) {
      session.keep(key, kept);
      renderFields();
      renderOutput();
    },
    markSensitive: (added) => changeSensitive((names) => new Set([...names, ...added])),
    redraw: renderOutput,
  });
  return setUpIntro({ privacy: setPrivacy, redaction: (enabled) => changeRedaction((s) => ({ ...s, enabled })) });
}

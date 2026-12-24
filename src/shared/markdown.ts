import { includesActivity, isSelected, selectedFields, type TablePreferences } from "./preferences.ts";
import type { ActivityEntry, ActivityKind, ExtractedField, RecordSnapshot } from "./types.ts";

/** Stated on every entry so a reader, human or LLM, never mistakes an internal note for a reply. */
const AUDIENCE: Partial<Record<ActivityKind, string>> = {
  comment: "customer-facing",
  work_note: "internal",
};

const singleLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Quoting keeps multi-line record text from being read as part of the document's own structure. */
const blockquote = (text: string) =>
  text.split("\n").map((line) => (line.trim() ? `> ${line.trimEnd()}` : ">")).join("\n");

function renderField(field: ExtractedField): string {
  const label = singleLine(field.label);
  if (field.unread) return `- **${label}:** _(not loaded)_`;
  if (!field.value) return `- **${label}:** _(empty)_`;
  if (!field.value.includes("\n")) return `- **${label}:** ${field.value}`;
  return `- **${label}:**\n\n${blockquote(field.value).replace(/^/gm, "  ")}\n`;
}

function renderFields(fields: ExtractedField[]): string[] {
  const sections = new Map<string, ExtractedField[]>();
  for (const field of fields) {
    const group = sections.get(field.section);
    if (group) group.push(field);
    else sections.set(field.section, [field]);
  }
  return [...sections].map(
    ([section, group]) => `## ${singleLine(section)}\n\n${group.map(renderField).join("\n").trimEnd()}`,
  );
}

function renderEntry(entry: ActivityEntry, index: number): string {
  const audience = AUDIENCE[entry.kind];
  const type = singleLine(entry.label) + (audience ? ` (${audience})` : "");
  const heading = [entry.timestamp || "Unknown time", entry.author || "Unknown author", type]
    .map(singleLine)
    .join(" | ");
  const body = [
    entry.text && blockquote(entry.text),
    entry.changes.map(({ field, change }) => `- ${singleLine(field)}: ${singleLine(change)}`).join("\n"),
  ].filter(Boolean);
  return [`### ${index + 1}. ${heading}`, ...body].join("\n\n");
}

export function includedEntries(record: RecordSnapshot, prefs: TablePreferences): ActivityEntry[] {
  // A comment made together with an update lists the changed fields too.
  const keepChanges = includesActivity(prefs, "field_change");
  return record.activity.entries
    .filter((entry) => includesActivity(prefs, entry.kind))
    .filter((entry) => keepChanges || entry.text || !entry.changes.length)
    .map((entry) => (keepChanges ? entry : { ...entry, changes: [] }));
}

/** Warnings about the fields. Those the user left out do not matter, so they are not mentioned. */
export function recordWarnings(record: RecordSnapshot, prefs: TablePreferences): string[] {
  const unread = selectedFields(prefs, record.fields).filter((field) => field.unread).length;
  if (!unread) return record.warnings;
  const subject = unread === 1 ? "1 selected field has" : `${unread} selected fields have`;
  return [...record.warnings, `${subject} not been loaded by the page, so the value is unknown.`];
}

/** The selected fields, less the one that identifies the record in privacy mode. */
export function includedFields(record: RecordSnapshot, prefs: TablePreferences): ExtractedField[] {
  const identifies = (field: ExtractedField) => !!field.value && field.value === record.displayValue;
  return selectedFields(prefs, record.fields).filter((field) => !(prefs.privacy && identifies(field)));
}

/** The record's number or name, unless the user left out the field it comes from. */
export function visibleIdentifier(record: RecordSnapshot, prefs: TablePreferences): string {
  const { displayValue, fields } = record;
  const deselected = fields.some((field) => field.value === displayValue && !isSelected(prefs, field.name));
  return prefs.privacy || deselected || !selectedFields(prefs, fields).length ? "" : displayValue;
}

const PRIVACY_NOTE = "The record's identifier, field changes and unrecognised activity were left out on purpose.";

/** `notes` are added to the warnings at the top. */
export function renderMarkdown(record: RecordSnapshot, prefs: TablePreferences, notes: string[] = []): string {
  const chosen = includedFields(record, prefs);
  const fields = prefs.includeEmpty ? chosen : chosen.filter((field) => field.value || field.unread);
  const entries = includedEntries(record, prefs);
  const wantsActivity = (Object.keys(prefs.activity) as ActivityKind[]).some((kind) => includesActivity(prefs, kind));

  const blocks = [`# ${singleLine(`${record.tableLabel} ${visibleIdentifier(record, prefs)}`)}`];
  blocks.push(
    [`- **Table:** ${record.table}`, prefs.includeLink && !prefs.privacy && record.url && `- **Link:** ${record.url}`]
      .filter(Boolean)
      .join("\n"),
  );
  const warnings = [...notes, ...(prefs.privacy ? [PRIVACY_NOTE] : []), ...recordWarnings(record, prefs)];
  if (warnings.length) blocks.push(renderNotes(warnings));
  blocks.push(...renderFields(fields));

  // A history that could not be read must not look like one that is empty.
  if (wantsActivity) {
    blocks.push("## Activity (oldest first)");
    if (record.activity.warnings.length) blocks.push(renderNotes(record.activity.warnings));
    const omitted = record.activity.entries.length - entries.length;
    if (omitted) blocks.push(`_${omitted} loaded ${omitted === 1 ? "entry" : "entries"} left out by the export settings._`);
    if (entries.length) blocks.push(...entries.map(renderEntry));
    else if (!omitted && record.activity.present) blocks.push("_No entries._");
  }
  return `${blocks.join("\n\n")}\n`;
}

const renderNotes = (warnings: string[]) => warnings.map((w) => `_Note: ${singleLine(w)}_`).join("\n\n");

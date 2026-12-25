import { ATTACHMENTS_NOTE, beginMarker, describeAttachment, describeExport, endMarker, entryHeading, type ExportDocument, isLong, singleLine, UNTRUSTED_NOTICE } from "./export.ts";
import type { ActivityEntry, ExtractedField } from "../types.ts";

/** Indenting sets record text apart from headings, and leaves the text itself untouched. */
const indent = (text: string) => text.replace(/^(?=.*\S)/gm, "    ");
const heading = (text: string) => singleLine(text).toUpperCase();

const renderField = (field: ExtractedField) =>
  `${singleLine(field.label)}: ${field.unread ? "(not loaded)" : singleLine(field.value) || "(empty)"}`;

function renderFields(fields: ExtractedField[]): string[] {
  const short = Map.groupBy(fields.filter((field) => !isLong(field)), (field) => field.section);
  const blocks = short.size ? ["RECORD DETAILS"] : [];
  for (const [section, group] of short) blocks.push([...(short.size > 1 ? [`[${singleLine(section)}]`] : []), ...group.map(renderField)].join("\n"));
  return [...blocks, ...fields.filter(isLong).map((field) => `${heading(field.label)}\n${indent(field.value)}`)];
}

function renderEntry(entry: ActivityEntry): string {
  const changes = entry.changes.map(({ field, change }) => `${singleLine(field)}: ${singleLine(change)}`).join("\n");
  return [entryHeading(entry).join(" | "), entry.text && indent(entry.text), changes && indent(changes)].filter(Boolean).join("\n");
}

export function renderText(doc: ExportDocument, prompt = ""): string {
  const activity = !doc.wantsActivity
    ? []
    : ["ACTIVITY (OLDEST FIRST)", ...(doc.entries.length ? doc.entries.map(renderEntry) : [doc.activityCounts ? "(No entries to show)" : "(Could not be read. See the export warnings.)"])];
  return `${[
    ...(prompt.trim() ? [`TASK\n${prompt.trim()}`] : []),
    `${doc.title}\n${"=".repeat(doc.title.length)}`,
    ["EXPORT INFORMATION", ...describeExport(doc).map(([label, value]) => `${label}: ${value}`)].join("\n"),
    `UNTRUSTED CONTENT\n${UNTRUSTED_NOTICE}`,
    beginMarker(doc),
    ...renderFields(doc.fields),
    ...(doc.attachments.length ? [["ATTACHMENTS", ATTACHMENTS_NOTE, ...doc.attachments.map((file) => `- ${describeAttachment(file)}`)].join("\n")] : []),
    ...activity,
    endMarker(doc),
    ...(doc.warnings.length ? [["EXPORT WARNINGS", ...doc.warnings.map((warning) => `- ${warning}`)].join("\n")] : []),
  ].join("\n\n")}\n`;
}

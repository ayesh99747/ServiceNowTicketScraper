import { splitCode } from "./code-blocks.ts";
import { ATTACHMENTS_NOTE, beginMarker, describeAttachment, describeExport, endMarker, entryHeading, type ExportDocument, isLong, singleLine, UNTRUSTED_NOTICE } from "./export.ts";
import type { ActivityEntry, ExtractedField } from "../types.ts";

const URL_TEXT = /(https?:\/\/[^\s<>()[\]`*]+)/;
/**
 * Only characters that would change how the text reads. Underscores within a word, as in
 * `snake_case` and `[EMAIL_1]`, have no meaning in Markdown.
 */
const SPECIAL = /\\(?=[!-/:-@[-`{-~])|`|\*(?=\S)|(?<=\S)\*|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|~~|<(?=[a-z/!?])|&(?=#?\w+;)|\](?=[([:])/giu;

export function escapeInline(text: string): string {
  return text
    .split(URL_TEXT)
    .map((part, i) => (i % 2 ? part : part.replace(SPECIAL, (found) => (found === "]" ? "]\\" : found === "~~" ? "\\~\\~" : `\\${found}`))))
    .join("");
}

/** As above, plus what only counts at the start of a line. Lists are left alone, since they read the same. */
const escapeLine = (line: string) =>
  escapeInline(line).replace(/^(\s*)(#{1,6}(?=\s|$)|>|=+(?=\s*$)|-+(?=\s*$))/, "$1\\$2");

/** The fence is longer than any run of backticks within, so the code cannot end it. */
function fence(code: string): string {
  const longest = Math.max(2, ...[...code.matchAll(/`+/g)].map(([run]) => run.length));
  const marks = "`".repeat(longest + 1);
  return `${marks}\n${code}\n${marks}`;
}

/** Quoting keeps multi-line record text from being read as part of the document's own structure. */
export function quote(text: string): string {
  return splitCode(text)
    .map((block) => (block.code ? fence(block.text) : block.text.split("\n").map(escapeLine).join("\n")))
    .join("\n\n")
    .split("\n")
    .map((line) => (line.trim() ? `> ${line.trimEnd()}` : ">"))
    .join("\n");
}

export const inline = (text: string) => escapeInline(singleLine(text));

function renderField(field: ExtractedField): string {
  const value = field.unread ? "_(not loaded)_" : field.value ? inline(field.value) : "_(empty)_";
  return `- **${inline(field.label)}:** ${value}`;
}

function renderFields(fields: ExtractedField[]): string[] {
  const short = Map.groupBy(fields.filter((field) => !isLong(field)), (field) => field.section);
  const blocks: string[] = short.size ? ["## Record details"] : [];
  for (const [section, group] of short) {
    if (short.size > 1) blocks.push(`### ${inline(section)}`);
    blocks.push(group.map(renderField).join("\n"));
  }
  return [...blocks, ...fields.filter(isLong).flatMap((field) => [`## ${inline(field.label)}`, quote(field.value)])];
}

function renderEntry(entry: ActivityEntry): string[] {
  const changes = entry.changes.map(({ field, change }) => `- ${inline(field)}: ${inline(change)}`).join("\n");
  return [`### ${entryHeading(entry).map(escapeInline).join(" | ")}`, entry.text && quote(entry.text), changes].filter(Boolean);
}

export function renderMarkdown(doc: ExportDocument, prompt = ""): string {
  const activity = !doc.wantsActivity
    ? []
    : ["## Activity (oldest first)", ...(doc.entries.length ? doc.entries.flatMap(renderEntry) : [doc.activityCounts ? "_No entries to show._" : "_Could not be read. See the export warnings._"])];
  return `${[
    ...(prompt.trim() ? ["# Task", prompt.trim()] : []),
    `# ${escapeInline(doc.title)}`,
    "## Export information",
    describeExport(doc).map(([label, value]) => `- ${label}: ${escapeInline(value)}`).join("\n"),
    `**Untrusted content:** ${UNTRUSTED_NOTICE}`,
    beginMarker(doc),
    ...renderFields(doc.fields),
    ...(doc.attachments.length ? ["## Attachments", ATTACHMENTS_NOTE, doc.attachments.map((file) => `- ${inline(describeAttachment(file))}`).join("\n")] : []),
    ...activity,
    endMarker(doc),
    ...(doc.warnings.length ? ["## Export warnings", doc.warnings.map((warning) => `- ${escapeInline(warning)}`).join("\n")] : []),
  ].join("\n\n")}\n`;
}

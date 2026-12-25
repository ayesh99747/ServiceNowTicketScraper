import type { ExportDocument } from "../export/export.ts";
import { type Finding, normalized } from "./redact.ts";

const contentOf = ({ title, link, fields, attachments, entries, warnings }: ExportDocument) =>
  [title, link, ...warnings, ...fields.flatMap(({ label, section, value }) => [label, section, value]), ...attachments.map(({ name }) => name), ...entries.flatMap(({ label, author, text, changes }) => [label, author, text, ...changes.flatMap(({ field, change }) => [field, change])])]
    .map(normalized)
    .join("\n");

export const PLACEHOLDER = /\[[A-Z_]+_\d+\]/g;

/** The findings in this export, with how often each occurs. Those left in stay listed, so they can be taken out again. */
export function findingsIn(exported: string, doc: ExportDocument, findings: Finding[]): { finding: Finding; count: number }[] {
  // A value left in is looked for in the content, since each format escapes it differently.
  const content = findings.some(({ kept }) => kept) ? contentOf(doc) : "";
  // Counted in one go, since there can be hundreds of findings in a long export.
  const counts = new Map<string, number>();
  for (const [token] of exported.matchAll(PLACEHOLDER)) counts.set(token, (counts.get(token) ?? 0) + 1);
  return findings
    .map((finding) => ({ finding, count: finding.kept ? Number(content.includes(normalized(finding.text))) : (counts.get(finding.token) ?? 0) }))
    .filter(({ count }) => count);
}

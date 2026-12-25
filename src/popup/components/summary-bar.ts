import { $, element } from "../dom.ts";
import type { ExportSummary } from "../session/export-summary.ts";

/** Says what the export holds, for those who do not open the preview. Always on show, right above the ways out. */

export const checkRows = (checks: ExportSummary["checks"]): HTMLElement[] =>
  checks.map(({ text, isFine }) => {
    const row = element("li", "", isFine ? "" : "warn");
    const sign = element("span", isFine ? "✓" : "⚠");
    sign.role = "img";
    sign.ariaLabel = isFine ? "In order:" : "Note:";
    row.append(sign, ` ${text}`);
    return row;
  });

let shown = "";

/** Null when there is nothing to export. */
export function showSummary(summary: ExportSummary | null): void {
  $("summary").hidden = !summary;
  if (!summary) return;
  // What deserves a second look comes first.
  const checks = summary.checks.toSorted((a, b) => Number(a.isFine) - Number(b.isFine));
  const next = JSON.stringify([summary.counts, checks]);
  if (next === shown) return;
  shown = next;
  $("summary-counts").textContent = summary.counts.map(({ count, of }) => `${count.toLocaleString()} ${of}`).join(" · ") || "Nothing";
  $("summary-checks").replaceChildren(...checkRows(checks));
}

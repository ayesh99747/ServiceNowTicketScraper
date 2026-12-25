import type { DateFormat } from "../../../shared/activity/chronology.ts";
import { isHidden, readText, singleLine } from "../../dom.ts";
import { creationGapWarning, entryLimitWarning, plural } from "../history.ts";

export interface StreamEvidence {
  stream: Element;
  totalCards: number;
  hiddenCards: number;
  collapsedEmails: number;
  /** Displayed timestamps, compared only if `format` is known. */
  oldest: string;
  createdOn: string;
  format: DateFormat | null;
}

/** The stream together with its own header and footer, which hold the count and any "load more" link. */
function streamPanel(stream: Element): Element {
  let panel = stream.parentElement ?? stream;
  for (let el = stream.parentElement; el && !/^(FORM|BODY)$/.test(el.tagName); el = el.parentElement) {
    if (/stream|activit/i.test(`${el.id} ${el.getAttribute("class") ?? ""}`)) panel = el;
  }
  return panel;
}

export function completenessWarnings(evidence: StreamEvidence): { loading: boolean; warnings: string[] } {
  const { stream, totalCards, hiddenCards, collapsedEmails, oldest, createdOn, format } = evidence;
  const panel = streamPanel(stream);
  const outsideCards = (selector: string) =>
    [...panel.querySelectorAll(selector)].filter((el) => !el.closest(".h-card") && !isHidden(el, panel));
  const warnings: string[] = [];

  const loading = outsideCards('[class*="loading"], [class*="spinner"], [aria-busy="true"]').length > 0;
  if (loading) warnings.push("The activity stream is still loading.");

  const loadMore = outsideCards('a, button, [role="button"]').some((el) =>
    /\b(load|show|view|see)\b.*\b(more|older|earlier|previous|all)\b|\bolder (entries|activities)\b/i.test(singleLine(el.textContent)),
  );
  if (loadMore) warnings.push("Older activity has not been loaded. Load it on the page to include it.");

  const heading = readText(panel, (el) => el === stream);
  const stated = Number(/\bactivit(?:y|ies)\b\s*[:(]?\s*(\d+)\b/i.exec(heading)?.[1] ?? 0);
  if (stated > totalCards) warnings.push(`ServiceNow reports ${plural(stated, "activity entry", "activity entries")} but only ${totalCards} loaded.`);

  warnings.push(...entryLimitWarning(totalCards));
  if (hiddenCards) warnings.push(`${plural(hiddenCards, "activity entry is", "activity entries are")} hidden by the activity filter on the page.`);
  if (collapsedEmails) {
    warnings.push(`The body of ${plural(collapsedEmails, "email")} is not loaded. Open "Show email details" on the page to include it.`);
  }

  warnings.push(...creationGapWarning(oldest, createdOn, format));
  return { loading, warnings };
}

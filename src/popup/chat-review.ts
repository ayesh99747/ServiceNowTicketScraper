import type { ActivityEntry } from "../shared/types.ts";
import { $, element } from "./dom.ts";
import type { ExportSummary } from "./export-summary.ts";

/** Shows what is about to be pasted and asks, where the user or the organisation wants that. */

export interface Review {
  /** The name of the chat. */
  chat: string;
  summary: ExportSummary;
  /** The internal work notes to be checked one by one, as they were exported. None unless the organisation requires it. */
  workNotes: ActivityEntry[];
  onAgree(): void;
  /** The user would rather read the export first. */
  onRead(): void;
}

let asked: Review | null = null;
const dialog = () => $<HTMLDialogElement>("review");

export function askForReview(review: Review): void {
  closeReview();
  const { chat, summary, workNotes } = review;
  $("review-title").textContent = `Open in ${chat}?`;
  $("review-record").textContent = summary.title;
  $("review-counts").replaceChildren(
    ...summary.counts.map(({ count, of }) => {
      const row = element("li");
      row.append(element("b", count.toLocaleString()), ` ${of}`);
      return row;
    }),
  );
  $("review-checks").replaceChildren(
    ...summary.checks.map(({ text, isFine }) => {
      const row = element("li", "", isFine ? "" : "warn");
      const sign = element("span", isFine ? "✓" : "⚠");
      sign.role = "img";
      sign.ariaLabel = isFine ? "In order:" : "Note:";
      row.append(sign, ` ${text}`);
      return row;
    }),
  );
  $("review-size").textContent = `Estimated size: ${summary.tokens.toLocaleString()} tokens`;
  $("review-notes").hidden = !workNotes.length;
  $("review-texts").replaceChildren(
    ...workNotes.map(({ timestamp, author, text }) => {
      const note = element("article");
      note.append(element("b", [timestamp || "Unknown time", author || "Unknown author"].join(", ")), element("p", text));
      return note;
    }),
  );
  const box = $<HTMLInputElement>("review-read");
  box.checked = false;
  box.required = workNotes.length > 0;
  $("review-read-label").textContent = `I have checked ${workNotes.length === 1 ? "this internal work note" : `these ${workNotes.length} internal work notes`}`;
  $("review-agree").textContent = `Open ${chat.replace("Microsoft ", "")}`;
  asked = review;
  dialog().showModal();
}

/** Also for when the record goes away, which must take its text along and must not be agreed to any more. */
export function closeReview(): void {
  asked = null;
  for (const id of ["review-record", "review-counts", "review-checks", "review-texts"]) $(id).replaceChildren();
  dialog().close();
}

export function setUpReview(): void {
  $("review-read-export").addEventListener("click", () => {
    const review = asked;
    closeReview();
    review?.onRead();
  });
  dialog().addEventListener("cancel", closeReview);
  // Not reached while the box for the work notes is required and unticked.
  $("review-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const review = asked;
    closeReview();
    review?.onAgree();
  });
}

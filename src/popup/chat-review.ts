import type { ActivityEntry } from "../shared/types.ts";
import { $, element } from "./dom.ts";

/** Shows what is about to be pasted and asks, where the organisation requires that. */

export interface Review {
  /** The name of the chat. */
  chat: string;
  /** What the export holds, one line each. */
  lines: string[];
  /** The internal work notes in it, as they were exported. */
  workNotes: ActivityEntry[];
  onAgree(): void;
}

let agreed: (() => void) | null = null;
const dialog = () => $<HTMLDialogElement>("review");

export function askForReview({ chat, lines, workNotes, onAgree }: Review): void {
  closeReview();
  $("review-title").textContent = `Paste this into ${chat}?`;
  $("review-lines").replaceChildren(...lines.map((line) => element("li", line)));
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
  $("review-agree").textContent = `Paste into ${chat}`;
  agreed = onAgree;
  dialog().showModal();
}

/** Also for when the record goes away, which must take its text along and must not be agreed to any more. */
export function closeReview(): void {
  agreed = null;
  $("review-lines").replaceChildren();
  $("review-texts").replaceChildren();
  dialog().close();
}

export function setUpReview(): void {
  $("review-cancel").addEventListener("click", closeReview);
  dialog().addEventListener("cancel", closeReview);
  // Not reached while the box for the work notes is required and unticked.
  $("review-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const act = agreed;
    closeReview();
    act?.();
  });
}

/**
 * These run inside the chat page, so each must stand alone: no imports, and nothing from outside.
 * None of them presses a key, clicks or submits. Sending is left to the user.
 */

/** The only place a record may go. */
export interface Target {
  origins: string[];
  boxes: string[];
  conversations: string[];
}
/** `elsewhere` is not the page that was opened. `occupied` is the right box, with something of the user's in it. `unconfirmed` is one with a changed version of the text. */
export type Look = "elsewhere" | "missing" | "occupied" | "ready" | "refused" | "pasted" | "unconfirmed";

/**
 * Finds the chat box, and pastes `text` into it unless that is null. Checks where it is in the same
 * step as it pastes, so that nothing can change in between. `hasTried` says whether it was pasted before,
 * and so whether what is in the box can be that.
 */
export function useChatBox({ origins, boxes, conversations }: Target, text: string | null, hasTried: boolean): Look {
  const isOfChat = ({ protocol, hostname }: { protocol: string; hostname: string }) => origins.includes(`${protocol}//${hostname}/*`);
  // A chat inside another site's page is not the one that was opened either.
  if (!isOfChat(location) || ![...location.ancestorOrigins].every((origin) => isOfChat(new URL(origin)))) return "elsewhere";
  // Google puts the number of the account first when there are several.
  const path = location.pathname.replace(/^\/u\/\d+(?=\/)/, "");
  if (window === window.top && conversations.some((start) => path.startsWith(start) && path.length > start.length)) return "elsewhere";

  const isUsable = (el: Element) => {
    const { width, height } = el.getBoundingClientRect();
    return width > 100 && height > 0 && getComputedStyle(el).visibility !== "hidden" && !(el as HTMLTextAreaElement).disabled && !(el as HTMLTextAreaElement).readOnly;
  };
  const box = boxes.flatMap((selector) => [...document.querySelectorAll<HTMLElement>(selector)]).find(isUsable);
  if (!box) return "missing";

  // Ignores spacing and invisible characters, which editors keep in an empty box.
  const plain = (value: string) => value.replace(/[\s\u200b-\u200d\u2060\ufeff]+/g, "");
  const present = plain(box.tagName === "TEXTAREA" ? (box as HTMLTextAreaElement).value : (box.textContent ?? ""));
  if (text !== null && present) {
    // A draft can begin like the text, such as with the same prompt.
    if (!hasTried) return "occupied";
    // Seen again on the next look, which shows that the page has kept it. The user may have typed after it.
    // A page can also change or shorten it, and it must not be pasted twice then either.
    const wanted = plain(text);
    return present.startsWith(wanted) ? "pasted" : present.startsWith(wanted.slice(0, 200)) ? "unconfirmed" : "occupied";
  }
  if (text === null) return "ready";

  box.focus();
  if (box.tagName === "TEXTAREA") {
    // Reaches the browser's own setter: what a page such as React puts in its way is not visible from here.
    (box as HTMLTextAreaElement).value = text;
    box.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }));
    return "refused";
  }
  // Editors handle a paste themselves. Typing the text instead could turn a line break into Enter, which sends.
  const data = new DataTransfer();
  data.setData("text/plain", text);
  const ignored = box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true, composed: true }));
  return ignored ? "refused" : "pasted";
}

/** Shows a note, or none for an empty message. With `cancelId` it stays, and offers to cancel that request. */
export function showNote(message: string, stays: number, cancelId: string | null): void {
  const id = "record-to-markdown-note";
  const shown = document.getElementById(id);
  if (shown && shown.dataset.message === message) return;
  shown?.remove();
  if (!message) return;
  const note = document.createElement("div");
  note.id = id;
  note.dataset.message = message;
  note.setAttribute("role", "status");
  note.textContent = message;
  note.style.cssText =
    "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:min(440px,90vw);padding:10px 16px;border-radius:8px;background:#0b6158;color:#fff;font:14px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px #0004";
  if (cancelId) {
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Don't paste";
    cancel.style.cssText = "margin-left:12px;padding:2px 10px;border:1px solid #fff;border-radius:6px;background:none;color:#fff;font:inherit;cursor:pointer";
    cancel.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "cancel-chat", id: cancelId }).catch(() => {});
      note.remove();
    });
    note.append(cancel);
  } else setTimeout(() => note.remove(), stays);
  document.documentElement.append(note);
}

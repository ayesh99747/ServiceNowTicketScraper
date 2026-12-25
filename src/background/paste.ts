/**
 * These run inside the chat page, so each must stand alone: no imports, and nothing from outside.
 * None of them presses a key, clicks or submits. Sending is left to the user.
 */

/** Finds the chat box, and pastes `text` into it unless that is null. */
export function useChatBox(boxes: string[], text: string | null): "missing" | "ready" | "pasted" | "refused" {
  const isUsable = (el: Element) => {
    const { width, height } = el.getBoundingClientRect();
    return width > 100 && height > 0 && getComputedStyle(el).visibility !== "hidden" && !(el as HTMLTextAreaElement).disabled && !(el as HTMLTextAreaElement).readOnly;
  };
  const known = boxes.flatMap((selector) => [...document.querySelectorAll(selector)]).find(isUsable);
  const area = (el: Element) => el.getBoundingClientRect().width * el.getBoundingClientRect().height;
  const largest = () => [...document.querySelectorAll("textarea, [contenteditable='true']")].filter(isUsable).toSorted((a, b) => area(b) - area(a))[0];
  const box = (known ?? largest()) as HTMLElement | undefined;
  if (!box) return "missing";
  if (text === null) return "ready";

  box.focus();
  if (box.tagName === "TEXTAREA") {
    const area = box as HTMLTextAreaElement;
    // Seen again on the next look, which shows that the page has kept it. Goes by the start and ignores
    // spacing, because a page may tidy or shorten the text, and it must never be pasted twice.
    const startOf = (value: string) => value.replace(/\s+/g, "");
    if (startOf(area.value).includes(startOf(text).slice(0, 200))) return "pasted";
    area.value = area.value ? `${area.value}\n${text}` : text;
    area.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }));
    return "refused";
  }
  // Editors handle a paste themselves. Typing the text instead could turn a line break into Enter, which sends.
  const data = new DataTransfer();
  data.setData("text/plain", text);
  const ignored = box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true, composed: true }));
  return ignored ? "refused" : "pasted";
}

export function showNote(message: string, stays: number): void {
  document.getElementById("record-to-markdown-note")?.remove();
  const note = document.createElement("div");
  note.id = "record-to-markdown-note";
  note.setAttribute("role", "status");
  note.textContent = message;
  note.style.cssText =
    "position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:min(440px,90vw);padding:10px 16px;border-radius:8px;background:#0b6158;color:#fff;font:14px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px #0004";
  document.documentElement.append(note);
  setTimeout(() => note.remove(), stays);
}

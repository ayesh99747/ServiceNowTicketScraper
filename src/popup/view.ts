import { $ } from "./dom.ts";

/** Which part of the window is on show. The collection is on top of the other two, and goes back to whichever is due. */

let part: "record" | "message" = "message";
let collecting = false;

export const isCollecting = () => collecting;

export function showPart(next: typeof part): void {
  part = next;
  render();
}
export function showCollecting(on: boolean): void {
  collecting = on;
  render();
}

function render(): void {
  // The collection borrows the record's frame. The style sheet swaps what differs.
  document.documentElement.classList.toggle("collecting", collecting);
  $("record").hidden = !collecting && part !== "record";
  $("message").hidden = collecting || part !== "message";
}

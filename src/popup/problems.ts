import { $, element } from "./dom.ts";

/**
 * How the user hears that something went wrong. There are three ways, by how much still works:
 * a page in place of the record when there is nothing to show (`showMessage` in popup.ts), a bar on top
 * when the record is fine but something else is not, and a line beside the buttons for a click that failed.
 */

interface Problem {
  text: string;
  retry?: (() => void) | undefined;
}
const problems = new Map<string, Problem>();

/** Shows the bar, or replaces what it says about the same thing. */
export function showProblem(about: string, text: string, retry?: () => void): void {
  problems.set(about, { text, retry });
  render();
}
function clearProblem(about: string): void {
  if (problems.delete(about)) render();
}

function render(): void {
  const bar = $("problems");
  const texts = [...new Set([...problems.values()].map(({ text }) => text))];
  const retries = [...problems.values()].flatMap(({ retry }) => retry ?? []);
  const button = (text: string, onClick: () => void) => {
    const el = element("button", text) as HTMLButtonElement;
    el.type = "button";
    el.addEventListener("click", onClick);
    return el;
  };
  bar.hidden = !texts.length;
  bar.replaceChildren(
    ...texts.map((text) => element("p", text)),
    ...(retries.length ? [button("Try again", () => retries.forEach((retry) => retry()))] : []),
    button("Dismiss", () => {
      problems.clear();
      render();
    }),
  );
}

/**
 * Saves a choice that already applies. `about` says what and where, so that only a later save of the
 * same thing settles a failed one. `save` must write the whole of it, because it may be run again.
 */
export function keepSaved(about: string, save: () => Promise<unknown>): void {
  save().then(
    () => clearProblem(about),
    (error) => showProblem(about, `Your change applies for now, but will be lost when this closes. ${messageOf(error)}`, () => keepSaved(about, save)),
  );
}

export const messageOf = (error: unknown) => (error instanceof Error && error.message ? error.message : "Something went wrong.");

/** What came of the last click on Copy or a chat. */
export function setStatus(text: string, failed = false): void {
  const status = $("status");
  status.textContent = text;
  status.classList.toggle("failed", failed);
}

/** The last resort, for what nothing else expected. The details are in the console, since they mean nothing to the user. */
export function catchTheRest(): void {
  const tell = () => showProblem("unexpected", "Something went wrong. If this does not look right, close it and open it again.");
  window.addEventListener("error", tell);
  window.addEventListener("unhandledrejection", tell);
}

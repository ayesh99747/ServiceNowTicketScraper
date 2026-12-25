import { $ } from "./dom.ts";

/** Explains the two kinds of protection, until the user has seen it once. Blocks nothing, and can be opened again. */

export interface IntroActions {
  privacy(on: boolean): void;
  redaction(on: boolean): void;
}
const SEEN_KEY = "introSeen";
let isOpen = false;

const show = () => void ($("intro").hidden = !isOpen);

/** Resolves once it is known whether to show it. */
export async function setUpIntro(actions: IntroActions): Promise<void> {
  const privacy = $<HTMLInputElement>("intro-privacy");
  const redact = $<HTMLInputElement>("intro-redact");
  privacy.addEventListener("change", () => actions.privacy(privacy.checked));
  redact.addEventListener("change", () => actions.redaction(redact.checked));
  $("intro-close").addEventListener("click", () => {
    isOpen = false;
    show();
    $("intro-open").focus();
    void chrome.storage.local.set({ [SEEN_KEY]: true });
  });
  $("intro-open").addEventListener("click", () => {
    isOpen = true;
    show();
    $("intro-close").focus();
  });
  isOpen = !(await chrome.storage.local.get(SEEN_KEY))[SEEN_KEY];
}

export function renderIntro({ privacy, redaction, enforced }: { privacy: boolean; redaction: boolean; enforced: boolean }): void {
  $<HTMLInputElement>("intro-privacy").checked = privacy;
  const redact = $<HTMLInputElement>("intro-redact");
  redact.checked = redaction;
  redact.disabled = enforced;
  show();
}

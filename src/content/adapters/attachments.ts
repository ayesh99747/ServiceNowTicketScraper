import type { Attachment } from "../../shared/types.ts";
import { singleLine } from "../dom.ts";

const LINK = /(?:^|\/)sys_attachment\.do\?/i;
const SIZE = /\b\d+(?:[.,]\d+)?\s?(?:bytes|[KMG]i?B)\b/i;
/** Next to each file are links such as "[view]" and "[rename]" to the same address. A file name can start with a bracket too. */
const ACTION = /^(?:\[[^\]]*\]|view|open|download|preview|rename|delete)$/i;
const HAS_EXTENSION = /\.[a-z0-9]{1,8}$/i;
/** Such as "syslog". A link within a post can have any text, so there only a name with an extension will do. */
const isBareName = (text: string, link: Element) => /^\S+$/.test(text) && !link.closest(".sn-as-card-body-journal");

/** Whether an activity entry has a file or a pasted image. The author's picture can be stored as an attachment too. */
export const hasFile = (parts: Iterable<Element>) =>
  [...parts].some((el) => LINK.test((el.tagName === "A" ? el.getAttribute("href") : el.tagName === "IMG" ? el.getAttribute("src") : "") ?? "") && !el.closest("[class*='avatar'], .sn-as-card-header"));

/** Files named among `links`, once each. Goes by the link's address, which is the same in every interface. */
export function readAttachments(links: Iterable<Element>): Attachment[] {
  const found = new Map<string, Attachment>();
  for (const link of links) {
    const address = link.getAttribute("href") ?? "";
    if (link.tagName !== "A" || !LINK.test(address)) continue;
    const name = [link.getAttribute("download"), link.textContent]
      .map(singleLine)
      .find((text) => text && !ACTION.test(text) && (HAS_EXTENSION.test(text) || isBareName(text, link)));
    const id = /[?&]sys_id=([0-9a-f]{32})/i.exec(address)?.[1] ?? name;
    if (!name || !id || found.has(id)) continue;
    found.set(id, { name, size: SIZE.exec(singleLine((link.closest("li, tr, [role='listitem'], [role='row']") ?? link).textContent))?.[0] ?? "" });
  }
  return [...found.values()];
}

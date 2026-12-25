import { KINDS, type Kind } from "../shared/detect.ts";
import { type ExportDocument } from "../shared/export.ts";
import { normalized, parseDomains, parsePatterns, type Finding, type RedactionPolicy, type RedactionSettings } from "../shared/redact.ts";
import { $ } from "./dom.ts";

const KIND_NAMES: Record<Kind, string> = {
  sensitive: "Fields you marked sensitive",
  credential: "Credentials and access tokens",
  email: "Email addresses",
  url: "Internal URLs",
  ip: "IP addresses",
  identifier: "Employee and customer IDs",
  phone: "Telephone numbers",
};

export interface RedactionActions {
  change(change: (settings: RedactionSettings) => RedactionSettings): void;
  /** Leaves a value in, or takes it out again, until the popup closes. */
  keep(key: string, kept: boolean): void;
}
let actions: RedactionActions;
let shown = "";
let previewed = "";

const contentOf = ({ title, link, fields, attachments, entries }: ExportDocument) =>
  [title, link, ...fields.map(({ value }) => value), ...attachments.map(({ name }) => name), ...entries.flatMap(({ author, text, changes }) => [author, text, ...changes.map(({ change }) => change)])]
    .map(normalized)
    .join("\n");

/** The findings in this export, with how often each occurs. Those left in stay listed, so they can be taken out again. */
export function findingsIn(exported: string, doc: ExportDocument, findings: Finding[]): { finding: Finding; count: number }[] {
  // A value left in is looked for in the content, since each format escapes it differently.
  const content = findings.some(({ kept }) => kept) ? contentOf(doc) : "";
  return findings
    .map((finding) => ({ finding, count: finding.kept ? Number(content.includes(normalized(finding.text))) : exported.split(finding.token).length - 1 }))
    .filter(({ count }) => count);
}

export function showRedactionSettings(settings: RedactionSettings, policy: RedactionPolicy): void {
  const added = [...policy.patterns, ...policy.domains];
  $("redact-policy").hidden = !added.length;
  $("redact-policy").textContent = `Your organisation also looks for: ${added.join(", ")}`;
  $<HTMLInputElement>("redact").checked = settings.enabled;
  $("redaction-body").hidden = !settings.enabled;
  for (const kind of KINDS) $<HTMLInputElement>(`redact-${kind}`).checked = settings.kinds[kind];
  $<HTMLTextAreaElement>("redact-patterns").value = settings.patterns.join("\n");
  $<HTMLTextAreaElement>("redact-domains").value = settings.domains.join("\n");
}

export function showFindings(items: { finding: Finding; count: number }[]): void {
  const next = JSON.stringify(items);
  if (next === shown) return;
  shown = next;
  const list = $("findings");
  const focused = document.activeElement?.closest<HTMLElement>("[data-key]")?.dataset.key;
  const onToken = document.activeElement?.matches(".locate");
  const scrolled = list.scrollTop;
  list.replaceChildren(
    ...items.map(({ finding, count }) => {
      const row = document.createElement("li");
      row.dataset.key = finding.key;
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = !finding.kept;
      box.addEventListener("change", () => actions.keep(finding.key, !box.checked));
      const value = document.createElement("span");
      value.textContent = finding.text.replace(/\s+/g, " ");
      value.title = finding.text;
      // Outside the label, so that looking for a value does not also untick it.
      const token = document.createElement(finding.kept ? "span" : "button");
      token.className = finding.kept ? "muted" : "muted locate";
      if (!finding.kept) {
        token.setAttribute("type", "button");
        token.title = "Show in the preview";
        token.addEventListener("click", () => locate(finding.token));
      }
      token.textContent = (finding.kept ? "left in" : finding.token) + (count > 1 ? ` ×${count}` : "");
      label.append(box, value);
      row.append(label, token);
      return row;
    }),
  );
  list.scrollTop = scrolled;
  if (focused) list.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"] ${onToken ? ".locate" : "input"}`)?.focus();
  $("no-findings").hidden = items.length > 0;
}

/** Scrolls the preview to a placeholder, and on to the next one each time. */
function locate(token: string): void {
  const marks = [...$("preview").querySelectorAll("mark")].filter((mark) => mark.textContent === token);
  const at = marks.findIndex((mark) => mark.classList.contains("located"));
  for (const mark of $("preview").querySelectorAll(".located")) mark.classList.remove("located");
  const next = marks[(at + 1) % marks.length];
  next?.classList.add("located");
  next?.scrollIntoView({ block: "center" });
}

/** Shows the export with its placeholders marked. The text itself is exactly what gets copied. */
export function showPreview(exported: string, findings: Finding[]): void {
  const originals = new Map(findings.filter(({ kept }) => !kept).map(({ token, text }) => [token, text]));
  const preview = $("preview");
  // Redrawing would lose the user's text selection.
  const next = JSON.stringify([exported, ...originals]);
  if (next === previewed) return;
  previewed = next;
  const scrolled = preview.scrollTop;
  preview.replaceChildren(
    ...exported.split(/(\[[A-Z_]+_\d+\])/).map((part) => {
      const original = originals.get(part);
      if (original === undefined) return part;
      const mark = document.createElement("mark");
      mark.textContent = part;
      mark.title = `Replaces: ${original}`;
      return mark;
    }),
  );
  preview.scrollTop = scrolled;
}

export function setUpRedaction(given: RedactionActions): void {
  actions = given;
  $("redact-kinds").append(
    ...KINDS.map((kind) => {
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.id = `redact-${kind}`;
      box.addEventListener("change", () => actions.change((s) => ({ ...s, kinds: { ...s.kinds, [kind]: box.checked } })));
      label.append(box, KIND_NAMES[kind]);
      return label;
    }),
  );
  $<HTMLInputElement>("redact").addEventListener("change", (event) => {
    const enabled = (event.target as HTMLInputElement).checked;
    $("redaction-body").hidden = !enabled;
    actions.change((s) => ({ ...s, enabled }));
  });
  $("redact-patterns").addEventListener("input", (event) => {
    const patterns = parsePatterns((event.target as HTMLTextAreaElement).value);
    actions.change((s) => ({ ...s, patterns }));
  });
  $("redact-domains").addEventListener("input", (event) => {
    const domains = parseDomains((event.target as HTMLTextAreaElement).value);
    actions.change((s) => ({ ...s, domains }));
  });
}

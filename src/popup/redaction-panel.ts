import { KINDS, type Kind } from "../shared/detect.ts";
import { parseDomains, parsePatterns, type Finding, type RedactionSettings } from "../shared/redact.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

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

/** The findings in this export, with how often each occurs. Those left in stay listed, so they can be taken out again. */
export function findingsIn(markdown: string, findings: Finding[]): { finding: Finding; count: number }[] {
  return findings
    .map((finding) => ({ finding, count: finding.kept ? 1 : markdown.split(finding.token).length - 1 }))
    .filter(({ count }) => count);
}

export function showRedactionSettings(settings: RedactionSettings): void {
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
      const token = document.createElement("span");
      token.className = "muted";
      token.textContent = (finding.kept ? "left in" : finding.token) + (count > 1 ? ` ×${count}` : "");
      label.append(box, value, token);
      row.append(label);
      return row;
    }),
  );
  list.scrollTop = scrolled;
  if (focused) list.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"] input`)?.focus();
  $("no-findings").hidden = items.length > 0;
}

/** Shows the Markdown with its placeholders marked. The text itself is exactly what gets copied. */
export function showPreview(markdown: string, findings: Finding[]): void {
  const originals = new Map(findings.filter(({ kept }) => !kept).map(({ token, text }) => [token, text]));
  const preview = $("preview");
  // Redrawing would lose the user's text selection.
  const next = JSON.stringify([markdown, ...originals]);
  if (next === previewed) return;
  previewed = next;
  const scrolled = preview.scrollTop;
  preview.replaceChildren(
    ...markdown.split(/(\[[A-Z_]+_\d+\])/).map((part) => {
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

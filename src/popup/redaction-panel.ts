import { KINDS, type Kind } from "../shared/detect.ts";
import { type ExportDocument } from "../shared/export.ts";
import { canLeaveIn, normalized, parseDomains, parseFieldNames, parsePatterns, withPolicy, type Finding, type RedactionPolicy, type RedactionSettings } from "../shared/redact.ts";
import type { ExtractedField } from "../shared/types.ts";
import { $, element } from "./dom.ts";

const KIND_NAMES: Record<Kind, string> = {
  sensitive: "Fields you marked sensitive",
  credential: "Credentials and access tokens",
  email: "Email addresses",
  url: "Internal URLs",
  ip: "IP addresses",
  identifier: "Employee and customer IDs",
  phone: "Telephone numbers",
};

const ONE: Record<Kind, string> = { sensitive: "Sensitive field", credential: "Credential", email: "Email address", url: "Internal URL", ip: "IP address", identifier: "ID", phone: "Phone number" };

export interface RedactionActions {
  change(change: (settings: RedactionSettings) => RedactionSettings): void;
  /** Leaves a value in, or takes it out again, until the popup closes. */
  keep(key: string, kept: boolean): void;
  markSensitive(names: string[]): void;
  /** Draws the review list and preview again, after a change to how they are shown. */
  redraw(): void;
}
let actions: RedactionActions;
let shown = "";
let previewed = "";
/** Values are hidden until asked for, since the screen may be shared. Never remembered. */
let revealAll = false;
let revealed = new Set<string>();
let onlyRedacted = false;
/** Which value each row is about. Not an attribute, since the value is part of it. */
const keys = new WeakMap<Element, string>();
const isRevealed = ({ key }: Finding) => revealAll || revealed.has(key);
const describe = (finding: Finding) => (isRevealed(finding) ? finding.text.replace(/\s+/g, " ") : `${ONE[finding.kind]} ••••••`);

/** For when another record is opened. */
export function hideValues(): void {
  revealAll = false;
  revealed = new Set();
}
/** For when the preview is needed whole. */
export function showWholePreview(): void {
  onlyRedacted = false;
  $<HTMLInputElement>("only-redacted").checked = false;
}

const contentOf = ({ title, link, fields, attachments, entries, warnings }: ExportDocument) =>
  [title, link, ...warnings, ...fields.flatMap(({ label, section, value }) => [label, section, value]), ...attachments.map(({ name }) => name), ...entries.flatMap(({ label, author, text, changes }) => [label, author, text, ...changes.flatMap(({ field, change }) => [field, change])])]
    .map(normalized)
    .join("\n");

const PLACEHOLDER = /\[[A-Z_]+_\d+\]/g;

/** The findings in this export, with how often each occurs. Those left in stay listed, so they can be taken out again. */
export function findingsIn(exported: string, doc: ExportDocument, findings: Finding[]): { finding: Finding; count: number }[] {
  // A value left in is looked for in the content, since each format escapes it differently.
  const content = findings.some(({ kept }) => kept) ? contentOf(doc) : "";
  // Counted in one go, since there can be hundreds of findings in a long export.
  const counts = new Map<string, number>();
  for (const [token] of exported.matchAll(PLACEHOLDER)) counts.set(token, (counts.get(token) ?? 0) + 1);
  return findings
    .map((finding) => ({ finding, count: finding.kept ? Number(content.includes(normalized(finding.text))) : (counts.get(finding.token) ?? 0) }))
    .filter(({ count }) => count);
}

export function showRedactionSettings(settings: RedactionSettings, policy: RedactionPolicy): void {
  showSwitches(settings, policy);
  const added = [...policy.patterns, ...policy.domains];
  $("redact-policy").hidden = !added.length;
  $("redact-policy").textContent = `Your organisation also looks for: ${added.join(", ")}`;
  $<HTMLTextAreaElement>("redact-patterns").value = settings.patterns.join("\n");
  $<HTMLTextAreaElement>("redact-domains").value = settings.domains.join("\n");
  $<HTMLTextAreaElement>("redact-suggestions").value = settings.suggestions.join("\n");
}

/** Apart from the text boxes, which must not be rewritten while the user types in them. */
export function showSwitches(settings: RedactionSettings, policy: RedactionPolicy): void {
  const { enabled, kinds } = withPolicy(settings, policy);
  const box = $<HTMLInputElement>("redact");
  box.checked = enabled;
  box.disabled = policy.enforced;
  $("redact-required").hidden = !policy.enforced;
  $("redaction-body").hidden = !enabled;
  for (const kind of KINDS) {
    const each = $<HTMLInputElement>(`redact-${kind}`);
    each.checked = kinds[kind];
    each.disabled = policy.enforced;
  }
}

/** Offers to mark fields that patterns cannot recognise. */
export function showSuggestions(fields: ExtractedField[]): void {
  const row = $("suggestions");
  row.hidden = !fields.length;
  const names = JSON.stringify(fields.map(({ name, label }) => [name, label]));
  if (row.dataset.names === names) return;
  row.dataset.names = names;
  const hadFocus = row.contains(document.activeElement);
  const button = (text: string, title: string, onClick: () => void) => {
    const el = element("button", text, "link") as HTMLButtonElement;
    el.type = "button";
    el.title = title;
    el.addEventListener("click", onClick);
    return el;
  };
  row.replaceChildren(
    element("span", "Often sensitive, but not found by itself:"),
    ...fields.map(({ name, label }) => {
      const el = button(`+ ${label}`, `Marks ${label} sensitive on this table`, () => actions.markSensitive([name]));
      el.dataset.suggested = name;
      return el;
    }),
    ...(fields.length > 1 ? [button("Mark all", "Marks all of these sensitive on this table", () => actions.markSensitive(fields.map(({ name }) => name)))] : []),
  );
  if (hadFocus) (row.querySelector("button") ?? $("redact")).focus();
}

export function showFindings(items: { finding: Finding; count: number }[], policy: RedactionPolicy): void {
  const mayLeaveIn = canLeaveIn(policy);
  $("findings-bar").hidden = !items.length;
  $("reveal-all").textContent = revealAll ? "Hide values" : "Show values";
  const next = JSON.stringify([items, mayLeaveIn, revealAll, [...revealed]]);
  if (next === shown) return;
  shown = next;
  const list = $("findings");
  const row = document.activeElement?.closest("#findings li");
  const focused = row && keys.get(row);
  const control = [".locate", ".reveal"].find((name) => document.activeElement?.matches(name)) ?? "input";
  const scrolled = list.scrollTop;
  list.replaceChildren(
    ...items.map(({ finding, count }) => {
      const row = document.createElement("li");
      keys.set(row, finding.key);
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = !finding.kept;
      box.disabled = !mayLeaveIn;
      box.addEventListener("change", () => actions.keep(finding.key, !box.checked));
      const value = document.createElement("span");
      value.textContent = describe(finding);
      if (isRevealed(finding)) value.title = finding.text;
      const reveal = element("button", isRevealed(finding) ? "Hide" : "Show", "link reveal") as HTMLButtonElement;
      reveal.type = "button";
      reveal.setAttribute("aria-label", `${reveal.textContent} the value of ${finding.token}`);
      reveal.hidden = revealAll;
      reveal.addEventListener("click", () => {
        if (!revealed.delete(finding.key)) revealed.add(finding.key);
        actions.redraw();
      });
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
      row.append(label, reveal, token);
      return row;
    }),
  );
  list.scrollTop = scrolled;
  if (focused) [...list.children].find((row) => keys.get(row) === focused)?.querySelector<HTMLElement>(control)?.focus();
  $("no-findings").hidden = items.length > 0;
}

/** Takes the record's text off the page, which is only hidden when there is no record to show. */
export function clearOutput(): void {
  shown = previewed = "";
  $("findings").replaceChildren();
  $("preview").replaceChildren();
  hideValues();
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

/** The lines with a placeholder and one on either side, to say what they are about. */
function redactedLines(exported: string, tokens: ReadonlySet<string>): { text: string; note: string } {
  const lines = exported.split("\n");
  const hits = lines.flatMap((line, i) => (line.match(PLACEHOLDER)?.some((token) => tokens.has(token)) ? [i] : []));
  if (!hits.length) return { text: exported, note: "Nothing was replaced in this export, so all of it is shown." };
  const near = new Set(hits.flatMap((i) => [i - 1, i, i + 1]));
  const text = lines.flatMap((line, i) => (near.has(i) ? [line] : near.has(i - 1) ? ["⋯"] : [])).join("\n");
  return { text, note: `Showing only the ${hits.length} ${hits.length === 1 ? "line" : "lines"} with redactions. Anything that was missed isn't here. Copying still takes the whole export.` };
}

/** Shows the export with its placeholders marked. Unless only part is asked for, the text is exactly what gets copied. */
export function showPreview(exported: string, findings: Finding[]): void {
  const originals = new Map(findings.filter(({ kept }) => !kept).map((finding) => [finding.token, finding]));
  const preview = $("preview");
  // Redrawing would lose the user's text selection.
  const next = JSON.stringify([exported, onlyRedacted, [...originals.values()].map((finding) => [finding.token, describe(finding)])]);
  if (next === previewed) return;
  previewed = next;
  const scrolled = preview.scrollTop;
  const { text, note } = onlyRedacted ? redactedLines(exported, new Set(originals.keys())) : { text: exported, note: "" };
  $("preview-note").hidden = !note;
  // Makes room for the preview, which is what the user asked to look at.
  $("redaction-body").classList.toggle("reviewing", onlyRedacted);
  $("preview-note").textContent = note;
  preview.replaceChildren(
    ...text.split(/(\[[A-Z_]+_\d+\])/).map((part) => {
      const original = originals.get(part);
      if (original === undefined) return part;
      const mark = document.createElement("mark");
      mark.textContent = part;
      mark.title = isRevealed(original) ? `Replaces: ${original.text}` : `${ONE[original.kind]}, hidden`;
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
  $("reveal-all").addEventListener("click", () => {
    revealAll = !revealAll;
    revealed = new Set();
    actions.redraw();
  });
  $<HTMLInputElement>("only-redacted").addEventListener("change", (event) => {
    onlyRedacted = (event.target as HTMLInputElement).checked;
    $("preview").scrollTop = 0;
    actions.redraw();
  });
  $("redact-suggestions").addEventListener("input", (event) => {
    const suggestions = parseFieldNames((event.target as HTMLTextAreaElement).value);
    actions.change((s) => ({ ...s, suggestions }));
  });
  $<HTMLInputElement>("redact").addEventListener("change", (event) => {
    const enabled = (event.target as HTMLInputElement).checked;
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

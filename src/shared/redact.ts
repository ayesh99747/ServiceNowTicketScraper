import { loadSetting, type Place, saveSetting } from "./instances.ts";
import { detect, KINDS, mergeSpans, type Kind, type Span } from "./detect.ts";
import { listOf, propertiesOf, readPolicy, textsOf } from "./policy.ts";
import type { ExtractedField, RecordSnapshot } from "./types.ts";

/** Kept for all tables, apart from presets, so that switching preset can never turn it off. */
export interface RedactionSettings {
  enabled: boolean;
  kinds: Record<Kind, boolean>;
  /** ID formats, where # is a digit and @ a letter. */
  patterns: string[];
  domains: string[];
}

export function defaultRedaction(): RedactionSettings {
  return { enabled: false, kinds: Object.fromEntries(KINDS.map((kind) => [kind, true])) as Record<Kind, boolean>, patterns: [], domains: [] };
}

export interface Finding {
  /** Identifies the value for the time the popup is open. Never stored, since it holds the value. */
  key: string;
  kind: Kind;
  text: string;
  token: string;
  /** The user chose to leave this one in. */
  kept: boolean;
}

const TOKEN: Record<Kind, string> = {
  sensitive: "SENSITIVE", credential: "CREDENTIAL", email: "EMAIL", url: "INTERNAL_URL", ip: "IP", identifier: "ID", phone: "PHONE",
};
/** Shorter values, such as "Yes" or "New", are too common to look for elsewhere. */
const MIN_REPEATED = 4;

/** What a field holds, when its name says so and its value alone might not. */
function kindOfField({ name, label }: ExtractedField): Kind | null {
  const words = `${name} ${label}`.replaceAll("_", " ");
  if (/\b(?:password|passphrase|secret|api key|access token)\b/i.test(words)) return "credential";
  if (/\b(?:employee|staff|personnel|payroll|badge|customer|client|account|member)\s+(?:id|no|number|code)\b/i.test(words)) return "identifier";
  if (/\b(?:phone|telephone|mobile|fax)\b/i.test(words)) return "phone";
  return null;
}

/**
 * Replaces what looks sensitive with placeholders. The same value always gets the same placeholder,
 * so the text still shows that two mentions are of one person or machine.
 */
export function redactRecord(
  record: RecordSnapshot,
  settings: RedactionSettings,
  /** Names of the fields marked sensitive on this table. */
  sensitiveFields: ReadonlySet<string>,
  kept: ReadonlySet<string>,
): { record: RecordSnapshot; findings: Finding[] } {
  if (!settings.enabled) return { record, findings: [] };
  const findings = new Map<string, Finding>();
  const counts = new Map<Kind, number>();

  const findingFor = (kind: Kind, text: string): Finding => {
    const key = keyOf(kind, text);
    let finding = findings.get(key);
    if (!finding) {
      const count = (counts.get(kind) ?? 0) + 1;
      counts.set(kind, count);
      finding = { key, kind, text, token: `[${TOKEN[kind]}_${count}]`, kept: kept.has(key) };
      findings.set(key, finding);
    }
    return finding;
  };
  const replace = (kind: Kind, text: string) => {
    const finding = findingFor(kind, text);
    return finding.kept ? text : finding.token;
  };

  // Sensitive values are looked for even if their field is not exported, since activity can repeat them.
  const marked = settings.kinds.sensitive ? record.fields.filter((field) => sensitiveFields.has(field.name)) : [];
  const values = marked
    .flatMap(({ value }) => (value.includes("\n") ? [value] : [value, ...value.split(/,\s+/)]))
    .map((value) => value.trim())
    .filter((value) => value.length >= MIN_REPEATED);
  let host = "";
  try {
    host = new URL(record.url).hostname;
  } catch {
    // An unsaved record has no address.
  }
  const options = { ...settings, values: [...new Set(values)], domains: [...settings.domains, host].filter(Boolean) };

  const clean = (text: string): string => {
    if (!text) return text;
    const isKept = ({ start, end, kind }: Span) => kept.has(keyOf(kind, text.slice(start, end)));
    let spans = detect(text, options);
    for (;;) {
      const left = mergeSpans(spans).filter(isKept);
      if (!left.length) break;
      for (const { start, end, kind } of left) findingFor(kind, text.slice(start, end));
      // Leaving in a long match must not leave in an email address or password within it.
      const inner = spans.filter((span) => !left.some(({ start, end }) => span.start === start && span.end === end));
      // Matches that only overlap have none that is the whole, so all of them stay in.
      spans = inner.length < spans.length ? inner : spans.filter((span) => !left.some(({ start, end }) => span.start >= start && span.end <= end));
    }
    const active = mergeSpans(spans.filter((span) => !isKept(span)));
    let out = "";
    let at = 0;
    for (const { start, end, kind } of active) {
      out += text.slice(at, start) + replace(kind, text.slice(start, end));
      at = end;
    }
    return out + text.slice(at);
  };

  /** For a value that is sensitive as a whole. If the user leaves it in, what it contains is still checked. */
  const replaceWhole = (kind: Kind, text: string) => {
    const finding = findingFor(kind, text);
    return finding.kept ? clean(text) : finding.token;
  };

  const wholeField = (field: ExtractedField): Kind | null => {
    if (settings.kinds.sensitive && sensitiveFields.has(field.name)) return "sensitive";
    const kind = kindOfField(field);
    return kind && settings.kinds[kind] ? kind : null;
  };
  const fields = record.fields.map((field) => {
    if (!field.value) return field;
    const kind = wholeField(field);
    return { ...field, value: kind ? replaceWhole(kind, field.value) : clean(field.value) };
  });
  const sensitiveLabels = new Set(marked.map(({ label }) => label.toLowerCase()));
  const entries = record.activity.entries.map((entry) => ({
    ...entry,
    author: clean(entry.author),
    text: clean(entry.text),
    changes: entry.changes.map(({ field, change }) => ({
      field,
      // Covers earlier values too, which nothing else on the page would connect to the field.
      change: change && sensitiveLabels.has(field.toLowerCase()) ? replaceWhole("sensitive", change) : clean(change),
    })),
  }));
  const identifier = record.fields.findIndex(({ value }) => value && value === record.displayValue);
  return {
    record: {
      ...record,
      displayValue: identifier >= 0 ? fields[identifier]!.value : clean(record.displayValue),
      url: clean(record.url),
      fields,
      activity: { ...record.activity, entries },
      ...(record.attachments && { attachments: record.attachments.map((file) => ({ ...file, name: clean(file.name) })) }),
    },
    findings: [...findings.values()],
  };
}

/** What two mentions of the same value have in common. */
export const normalized = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
const keyOf = (kind: Kind, text: string) => `${kind}:${normalized(text)}`;

const SETTINGS_KEY = "redaction";

/** What the organisation always adds to the user's own settings. */
export interface RedactionPolicy {
  patterns: string[];
  domains: string[];
  /** On this table. */
  sensitiveFields: ReadonlySet<string>;
}
export const noPolicy = (): RedactionPolicy => ({ patterns: [], domains: [], sensitiveFields: new Set() });

export const withPolicy = (settings: RedactionSettings, policy: RedactionPolicy): RedactionSettings => ({
  ...settings,
  patterns: [...new Set([...policy.patterns, ...settings.patterns])],
  domains: [...new Set([...policy.domains, ...settings.domains])],
});

export async function loadRedaction(place: Place): Promise<{ settings: RedactionSettings; sensitiveFields: Set<string>; policy: RedactionPolicy }> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  const sensitive = await loadSetting<string[]>("sensitive", place);
  const saved = stored[SETTINGS_KEY] as Partial<RedactionSettings> | undefined;
  const given = propertiesOf(await readPolicy("redaction"));
  // Only where the user starts from: once they change a redaction setting, theirs counts.
  const defaults = { ...defaultRedaction(), enabled: given["enabled"] === true };
  const marked = listOf(given["sensitiveFields"]).map(propertiesOf).filter((entry) => String(entry["table"]).toLowerCase() === place.table);
  return {
    policy: {
      patterns: parsePatterns(textsOf(given["patterns"]).join("\n")),
      domains: parseDomains(textsOf(given["domains"]).join("\n")),
      sensitiveFields: new Set(marked.flatMap((entry) => textsOf(entry["fields"]))),
    },
    settings: { ...defaults, ...saved, kinds: { ...defaults.kinds, ...saved?.kinds } },
    sensitiveFields: new Set(sensitive.value),
  };
}
export const saveRedaction = (settings: RedactionSettings) => chrome.storage.local.set({ [SETTINGS_KEY]: settings });
export const saveSensitiveFields = (place: Place, names: Iterable<string>) => saveSetting("sensitive", place, [...names]);

/** Shortest ID format or domain accepted. Anything less would match half the text. */
const MIN_FORMAT = 3;
/** One entry per line or comma. Domains may be pasted as addresses. */
export const parsePatterns = (text: string) => [...new Set(text.split(/[\n,]/).map((line) => line.trim()).filter((line) => line.length >= MIN_FORMAT))];
export const parseDomains = (text: string) =>
  parsePatterns(text)
    .map((line) => line.toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/^(?:\*?\.)+/, "").replace(/[/:?#].*$/, ""))
    .filter((domain) => domain.length >= MIN_FORMAT && /^[\w.-]+$/.test(domain));

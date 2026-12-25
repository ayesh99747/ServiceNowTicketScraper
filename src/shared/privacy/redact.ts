import { loadSetting, type Place, saveSetting } from "../instances.ts";
import { type DetectOptions, detector, KINDS, mergeSpans, type Kind, type Span } from "./detect.ts";
import { digest } from "../digest.ts";
import { REDACTION } from "../limits.ts";
import { listOf, propertiesOf, readPolicy, textsOf, wildcard } from "../policy/policy.ts";
import { read, write } from "../storage.ts";
import type { ExtractedField, RecordSnapshot } from "../types.ts";

/** Kept for all tables, apart from presets, so that switching preset can never turn it off. */
export interface RedactionSettings {
  enabled: boolean;
  kinds: Record<Kind, boolean>;
  /** ID formats, where # is a digit and @ a letter. */
  patterns: string[];
  domains: string[];
  /** Column names worth marking sensitive, where * stands for anything. Only ever suggested, on any table that has them. */
  suggestions: string[];
}

/** People and personal details that pattern matching cannot recognise. */
const SUGGESTED = ["caller_id", "requested_for", "opened_for", "contact", "consumer", "watch_list", "work_notes_list", "location", "*birth*", "*passport*", "*national_id*", "*home_address*", "*salary*"];

export function defaultRedaction(): RedactionSettings {
  return { enabled: false, kinds: Object.fromEntries(KINDS.map((kind) => [kind, true])) as Record<Kind, boolean>, patterns: [], domains: [], suggestions: [...SUGGESTED] };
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

/** Placeholders already given out, so that they go on meaning the same. Holds fingerprints of the values, and never the values. */
export interface Ledger {
  /** Mixed into every fingerprint. */
  salt: string;
  tokens: Record<string, string>;
  /** Placeholders to stay clear of, since they occur as plain text. */
  taken?: string[];
}

export interface Redacted {
  record: RecordSnapshot;
  findings: Finding[];
  /** Text of the record itself that looks like a placeholder, whether or not it is exported. */
  lookalikes: string[];
}

const TOKEN: Record<Kind, string> = {
  sensitive: "SENSITIVE", credential: "CREDENTIAL", email: "EMAIL", url: "INTERNAL_URL", ip: "IP", identifier: "ID", phone: "PHONE",
};
const TOKENS = Object.values(TOKEN).join("|");
/** Any mention of a placeholder, and one written exactly like ours. */
const MENTION = new RegExp(`(${TOKENS})_(\\d+)`, "gi");
const LOOKALIKE = new RegExp(`\\[(?:${TOKENS})_\\d+\\]`, "g");

/**
 * Remembers what was found in each text while the settings stay the same, because a page that loads
 * more activity reports all of it again. Holds the texts of the last record, so its owner must clear it.
 */
export class Search {
  #key = "";
  #find: (text: string) => Span[] = () => [];
  #found = new Map<string, Span[]>();

  using({ kinds, patterns, domains, values }: DetectOptions): (text: string) => Span[] {
    const key = JSON.stringify([kinds, patterns, domains, values]);
    if (key !== this.#key) {
      this.clear();
      this.#find = detector({ kinds, patterns, domains, values });
      this.#key = key;
    }
    const earlier = this.#found;
    // Starts anew each time, so that texts no longer in the record are let go.
    const found = (this.#found = new Map<string, Span[]>());
    const find = this.#find;
    return (text) => {
      let spans = found.get(text);
      if (!spans) found.set(text, (spans = earlier.get(text) ?? find(text)));
      return spans;
    };
  }
  /** The settings can hold values as well, those of sensitive fields. */
  clear(): void {
    this.#key = "";
    this.#find = () => [];
    this.#found = new Map();
  }
}

/** What a field holds, when its name says so and its value alone might not. */
function kindOfField({ name, label }: ExtractedField): Kind | null {
  const words = `${name} ${label}`.replaceAll("_", " ");
  if (/\b(?:password|passphrase|secret|api key|access token)\b/i.test(words)) return "credential";
  if (/\b(?:employee|staff|personnel|payroll|badge|customer|client|account|member)\s+(?:id|no|number|code)\b/i.test(words)) return "identifier";
  if (/\b(?:phone|telephone|mobile|fax)\b/i.test(words)) return "phone";
  return null;
}

/** Fields on this form that are worth marking, less those already marked or found by their name anyway. */
export function suggestFields(fields: ExtractedField[], suggestions: string[], marked: ReadonlySet<string>): ExtractedField[] {
  const wanted = suggestions.map(wildcard);
  return fields.filter((field) => !marked.has(field.name) && !kindOfField(field) && wanted.some((name) => name.test(field.name)));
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
  search = new Search(),
  /** Values in it keep the placeholder they had, so that it means the same to whoever has that export. */
  last: Ledger | null = null,
): Redacted {
  if (!settings.enabled) return { record, findings: [], lookalikes: [] };
  const findings = new Map<string, Finding>();
  const counts = new Map<Kind, number>();
  // The record can already hold text such as [EMAIL_1], from an earlier export pasted into it. Reusing
  // that number would make two different things look like one.
  const original = JSON.stringify(record);
  const taken = new Set([...original.matchAll(MENTION)].map(([, name, number]) => `${name!.toUpperCase()}_${Number(number)}`));
  for (const token of [...Object.values(last?.tokens ?? {}), ...(last?.taken ?? [])]) taken.add(token.slice(1, -1));
  const lookalikes = [...new Set(original.match(LOOKALIKE))];

  const findingFor = (kind: Kind, text: string): Finding => {
    const key = keyOf(kind, text);
    let finding = findings.get(key);
    if (!finding) {
      let token = last?.tokens[digest(last.salt + key)];
      if (!token) {
        let count = (counts.get(kind) ?? 0) + 1;
        while (taken.has(`${TOKEN[kind]}_${count}`)) count++;
        counts.set(kind, count);
        token = `[${TOKEN[kind]}_${count}]`;
      }
      finding = { key, kind, text, token, kept: kept.has(key) };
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
    .filter((value) => value.length >= REDACTION.repeatedValue);
  let host = "";
  try {
    host = new URL(record.url).hostname;
  } catch {
    // An unsaved record has no address.
  }
  const find = search.using({ ...settings, values: [...new Set(values)], domains: [...settings.domains, host].filter(Boolean) });

  const clean = (text: string): string => {
    if (!text) return text;
    const isKept = ({ start, end, kind }: Span) => kept.has(keyOf(kind, text.slice(start, end)));
    let spans = find(text);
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
    const named = { ...field, label: clean(field.label), section: clean(field.section) };
    if (!field.value) return named;
    const kind = wholeField(field);
    return { ...named, value: kind ? replaceWhole(kind, field.value) : clean(field.value) };
  });
  const sensitiveLabels = new Set(marked.map(({ label }) => label.toLowerCase()));
  const entries = record.activity.entries.map((entry) => ({
    ...entry,
    label: clean(entry.label),
    author: clean(entry.author),
    text: clean(entry.text),
    changes: entry.changes.map(({ field, change }) => ({
      field: clean(field),
      // Covers earlier values too, which nothing else on the page would connect to the field.
      change: change && sensitiveLabels.has(field.toLowerCase()) ? replaceWhole("sensitive", change) : clean(change),
    })),
  }));
  const identifier = record.fields.findIndex(({ value }) => value && value === record.displayValue);
  return {
    record: {
      ...record,
      displayValue: identifier >= 0 ? fields[identifier]!.value : clean(record.displayValue),
      tableLabel: clean(record.tableLabel),
      url: clean(record.url),
      warnings: record.warnings.map(clean),
      fields,
      activity: { ...record.activity, entries, warnings: record.activity.warnings.map(clean) },
      ...(record.attachments && { attachments: record.attachments.map((file) => ({ ...file, name: clean(file.name) })) }),
    },
    findings: [...findings.values()],
    lookalikes,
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
  suggestions: string[];
  /** Redaction is on for every kind, and users cannot turn any of it off. */
  enforced: boolean;
  /** With `enforced`, whether users may still leave in a value they reviewed. */
  allowExceptions: boolean;
  /** Tells this policy from any other. */
  rules: string;
}
/** A policy as a fingerprint. */
const rulesOf = (given: unknown) => digest(JSON.stringify(given ?? null));
/** What the organisation says now, to compare with the `rules` something was redacted under. */
export const currentRules = async () => rulesOf(await readPolicy("redaction"));
export const noPolicy = (): RedactionPolicy => ({ patterns: [], domains: [], sensitiveFields: new Set(), suggestions: [], enforced: false, allowExceptions: false, rules: rulesOf(null) });
export const canLeaveIn = ({ enforced, allowExceptions }: RedactionPolicy) => !enforced || allowExceptions;

export const withPolicy = (settings: RedactionSettings, policy: RedactionPolicy): RedactionSettings => ({
  ...settings,
  ...(policy.enforced && { enabled: true, kinds: defaultRedaction().kinds }),
  suggestions: [...new Set([...policy.suggestions, ...settings.suggestions])],
  patterns: [...new Set([...policy.patterns, ...settings.patterns])],
  domains: [...new Set([...policy.domains, ...settings.domains])],
});

export async function loadRedaction(place: Place): Promise<{ settings: RedactionSettings; sensitiveFields: Set<string>; policy: RedactionPolicy }> {
  const stored = await read<Record<string, unknown>>("local", SETTINGS_KEY);
  const sensitive = await loadSetting<string[]>("sensitive", place);
  const saved = stored[SETTINGS_KEY] as Partial<RedactionSettings> | undefined;
  const raw = await readPolicy("redaction");
  const given = propertiesOf(raw);
  // Only where the user starts from: once they change a redaction setting, theirs counts.
  const defaults = { ...defaultRedaction(), enabled: given["enabled"] === true };
  const marked = listOf(given["sensitiveFields"]).map(propertiesOf).filter((entry) => String(entry["table"]).toLowerCase() === place.table);
  return {
    policy: {
      patterns: parsePatterns(textsOf(given["patterns"]).join("\n")),
      domains: parseDomains(textsOf(given["domains"]).join("\n")),
      sensitiveFields: new Set(marked.flatMap((entry) => textsOf(entry["fields"]))),
      suggestions: parseFieldNames(textsOf(given["suggestedFields"]).join("\n")),
      enforced: given["enforced"] === true,
      allowExceptions: given["allowExceptions"] === true,
      rules: rulesOf(raw),
    },
    settings: { ...defaults, ...saved, kinds: { ...defaults.kinds, ...saved?.kinds } },
    sensitiveFields: new Set(sensitive.value),
  };
}
export const saveRedaction = (settings: RedactionSettings) => write("local", { [SETTINGS_KEY]: settings });
export const saveSensitiveFields = (place: Place, names: Iterable<string>) => saveSetting("sensitive", place, [...names]);

/** One entry per line or comma. Domains may be pasted as addresses. */
export const parsePatterns = (text: string) => [...new Set(text.split(/[\n,]/).map((line) => line.trim()).filter((line) => line.length >= REDACTION.idFormat))];
/** Column names, which are lower case in ServiceNow. */
export const parseFieldNames = (text: string) => parsePatterns(text).map((line) => line.toLowerCase()).filter((name) => /^[a-z0-9_.*]+$/.test(name) && /[a-z]/.test(name));
export const parseDomains = (text: string) =>
  parsePatterns(text)
    .map((line) => line.toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/^(?:\*?\.)+/, "").replace(/[/:?#].*$/, ""))
    .filter((domain) => domain.length >= REDACTION.idFormat && /^[\w.-]+$/.test(domain));

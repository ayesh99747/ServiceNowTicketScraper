/**
 * Finds text that looks sensitive. Everything here is a pattern match on one string: no network, no
 * model, no memory. It leans towards flagging too much, because the user reviews what was found.
 */

export const KINDS = ["sensitive", "credential", "email", "url", "ip", "identifier", "phone"] as const;
export type Kind = (typeof KINDS)[number];

export interface Span {
  start: number;
  end: number;
  kind: Kind;
}
export interface DetectOptions {
  kinds: Record<Kind, boolean>;
  /** The user's own ID formats, where # is a digit and @ a letter. */
  patterns: string[];
  /** Domains the user considers internal, and the instance's own host. */
  domains: string[];
  /** Values of fields marked sensitive, to be found wherever they are repeated. */
  values: string[];
}

/** Which kind names a stretch of text that is several at once, most serious first. */
const SEVERITY: Kind[] = ["credential", "sensitive", "identifier", "email", "phone", "ip", "url"];

/** Leaves "-" alone: it means nothing outside a character class, and escaping it is an error with the `u` flag. */
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Every pattern used with `matches` needs these flags. Set once, so that fixed patterns compile once. */
const finder = (pattern: RegExp | string, flags = "") =>
  typeof pattern === "string" ? new RegExp(pattern, `${flags}dg`) : new RegExp(pattern, `${pattern.flags}dg`);

/** Spans of the first capturing group, or of the whole match if there is none. Takes a pattern from `finder`. */
function* matches(text: string, pattern: RegExp, kind: Kind): Generator<Span> {
  for (const match of text.matchAll(pattern)) {
    const [start, end] = match.indices!.slice(1).find(Boolean) ?? match.indices![0]!;
    if (end > start) yield { start, end, kind };
  }
}

const SECRET_NAME = "(?:pass(?:word|phrase|wd|code)|pwd|(?:client[_ -]?)?secret(?:[_ -]?key)?|(?:api|access|private|account)[_ -]?key|(?:[a-z]{2,10}[_ -]?)?token|g_ck|jsessionid|glide_user_route|glide_session_store|glide_user(?:_session)?|credentials?)";
const CREDENTIALS = [
  // Headers, cookies and form values in a HAR file, or copied from the browser's developer tools.
  new RegExp(`"name"\\s*:\\s*"(?:x-)?${SECRET_NAME}"\\s*,\\s*"value"\\s*:\\s*"([^"\\n]{3,})"`, "i"),
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/,
  /\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?/, // JSON Web Token
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[abeprs]-[\w-]{10,}|AIza[\w-]{30,}|(?:sk|pk|rk)[-_][\w-]{16,})/,
  /\bauthorization["']?\s*[:=]\s*["']?(?:bearer|basic)\s+([\w.~+/=-]{6,})/i,
  // Elsewhere "basic" is an ordinary word, so want a digit or padding.
  /\b(?:bearer|basic)\s+((?=[^\s]*[\d=])[\w.~+/=-]{12,})/i,
  /:\/\/[^\s/:@]{1,64}:([^\s/@]{1,128})@/,
  /[?&](?:sig|signature|key|code|auth|sid)=([^\s&#"'<>]{6,})/i,
  new RegExp(`(?<![a-z])${SECRET_NAME}["']?(?:\\s+(?:is|was))?\\s*[:=]\\s*(?:"([^"\\n]{3,})"|'([^'\\n]{3,})'|([^\\s"'<>]{3,}[^\\s"'<>.,;)]))`, "i"),
  // Without a colon this could be a sentence ("the password is expired"), so want a digit or symbol.
  new RegExp(`(?<![a-z])${SECRET_NAME}\\s+(?:is|was|to)\\s+["']?((?=[^\\s"']*[\\d!@#$%^&*_+=])[^\\s"'<>]{4,}[^\\s"'<>.,;)])`, "i"),
].map((pattern) => finder(pattern));

/** Leaves out legal but rare characters such as = and ?, which nearly always belong to what comes before. */
const EMAIL = finder(/\w[\w.%'+~-]{0,63}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+/i);

const URL_LIKE = /\b[a-z][a-z0-9+.-]{1,15}:\/\/(?:[^\s/@<>"']{1,200}@)?(\[[0-9a-f:.]+\]|[^\s/:?#<>"'()]+)[^\s<>"'`]*/gi;
const PRIVATE_HOST = /^(?:localhost|[^.]+|10\..*|127\..*|192\.168\..*|169\.254\..*|172\.(?:1[6-9]|2\d|3[01])\..*|\[.*\])$/i;
const INTERNAL_SUFFIXES = ["local", "internal", "intranet", "intra", "corp", "lan", "private", "service-now.com"];

/** Made once for all the texts they are used on. */
interface HostPatterns {
  isInternal: RegExp;
  named: RegExp;
  listed: RegExp | null;
}
function hostPatterns(domains: string[]): HostPatterns {
  const suffix = `(?:${[...INTERNAL_SUFFIXES, ...domains].map(escape).join("|")})`;
  return {
    isInternal: new RegExp(`(?:^|\\.)${suffix}$`, "i"),
    // Hosts named without a scheme. A listed domain counts by itself, a mere suffix such as "local" does not.
    named: finder(`(?<![\\w@.-]|://)(?:[a-z0-9_-]{1,63}\\.)+${suffix}(?![\\w-]|\\.\\w)(?::\\d+)?(?:/[^\\s<>"'),;]*)?`, "i"),
    listed: domains.length ? finder(`(?<![\\w@.-]|://)(?:${domains.map(escape).join("|")})(?![\\w-]|\\.\\w)(?:/[^\\s<>"'),;]*)?`, "i") : null,
  };
}

function* internalAddresses(text: string, hosts: HostPatterns): Generator<Span> {
  for (const match of text.matchAll(URL_LIKE)) {
    if (!PRIVATE_HOST.test(match[1]!) && !hosts.isInternal.test(match[1]!.replace(/\.$/, ""))) continue;
    const url = match[0].replace(/[).,;:!?\]}*]+$/, "");
    yield { start: match.index, end: match.index + url.length, kind: "url" };
  }
  for (const span of namedHosts(text, hosts)) yield { ...span, end: span.start + text.slice(span.start, span.end).replace(/[.:!?]+$/, "").length };
}

const NETWORK_SHARE = finder(/\\\\[\w.-]{2,}\\[^\s"'<>|]*/);

function* namedHosts(text: string, { named, listed }: HostPatterns): Generator<Span> {
  yield* matches(text, NETWORK_SHARE, "url");
  yield* matches(text, named, "url");
  if (listed) yield* matches(text, listed, "url");
}

const OCTET = "(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)";
const IPV4 = finder(`(?<![\\w.])(?:${OCTET}\\.){3}${OCTET}(?!\\w|\\.\\d)`);
const IPV6 = finder(/(?<![\w:.])(?:[0-9a-f]{0,4}:){2,7}(?:(?:\d{1,3}\.){3}\d{1,3}|[0-9a-f]{0,4})(?![\w:])/i);

function* ipAddresses(text: string): Generator<Span> {
  for (const span of matches(text, IPV4, "ip")) {
    // Software versions have the same shape.
    if (!/\b(?:version|ver|v|build|release)[ .:]*$/i.test(text.slice(Math.max(0, span.start - 12), span.start))) yield span;
  }
  for (const span of matches(text, IPV6, "ip")) {
    const address = text.slice(span.start, span.end);
    if (/\d/.test(address) && URL.canParse(`http://[${address}]`)) yield span;
  }
}

/** "Phone" can end a longer name, such as "homephone". The others end ordinary words, such as "string". */
const PHONE_LABEL = "(?:phone|(?<![a-z])(?:tele?|mobile|mob|cell|fax|call|ring|whatsapp))\\W{0,3}(?:(?:me|us|them|on|at|is|number|no|nr)\\W{1,3}){0,3}";
const PHONE_WORD = new RegExp(`${PHONE_LABEL}$`, "i");
/** Digits straight after a colon are usually part of a time or an address, unless a phone label comes before it. */
const PHONE_RUN = new RegExp(`(?<![\\w./#])(?:(?<!:)|(?<=${PHONE_LABEL}))[+(]?\\d[\\d ().-]{4,60}\\d(?!\\w)`, "gi");
const DATE = /^(?:\d{4}[-. ]\d{1,2}[-. ]\d{1,2}|\d{1,2}[-. ]\d{1,2}[-. ]\d{4})\b/;

function isPhone(candidate: string, before: string): boolean {
  const digits = candidate.replace(/\D/g, "");
  if (DATE.test(candidate) || digits.length > 15) return false;
  if (candidate.startsWith("+")) return digits.length >= 8;
  if (PHONE_WORD.test(before)) return digits.length >= 6;
  if (/^(?:1[ .-])?\(?\d{3}\)?[ .-]?\d{3}[ .-]\d{4}$/.test(candidate)) return true;
  // National numbers start with 0. A run of zeros is a padded reference number instead.
  return /^\(?0(?!00)/.test(candidate) && digits.length >= 10 && digits.length <= (digits.startsWith("00") ? 15 : 11);
}

function* phoneNumbers(text: string): Generator<Span> {
  for (const run of text.matchAll(PHONE_RUN)) {
    // A run can hold a number next to a date or another number, so try each stretch of digit groups.
    const groups = [...run[0].matchAll(/[+(]{0,2}\d+/g)].map((g) => ({ start: run.index + g.index, end: run.index + g.index + g[0].length }));
    for (let i = 0; i < groups.length; i++) {
      for (let j = Math.min(groups.length - 1, i + 7); j >= i; j--) {
        const [start, end] = [groups[i]!.start, groups[j]!.end];
        // A year is the start of the next date, not the end of a number.
        if (/^\d{4}-\d{2}-\d{2}/.test(text.slice(groups[j]!.start))) continue;
        if (!isPhone(text.slice(start, end), text.slice(Math.max(0, start - 30), start))) continue;
        yield { start, end, kind: "phone" };
        i = j;
        break;
      }
    }
  }
}

const PARTY = "(?:employee|staff|personnel|payroll|worker|badge|customer|client|account|member|patient|student|user)";
const LABELLED_ID = finder(`\\b${PARTY}(?:[ _-]?(?:id|no|nr|num|number|code|ref|reference)\\b\\.?(?:\\s+is)?\\s*[:=#]?|\\s*#)\\s*["']?((?=[\\w-]*\\d)[a-z0-9][\\w-]{2,})`, "i");

/** Turns `EMP-####` into a pattern. No wildcards, so nothing the user types can be slow to match. */
const idPattern = (format: string) =>
  finder(`(?<![\\p{L}\\p{N}])${[...format].map((c) => (c === "#" ? "\\d" : c === "@" ? "\\p{L}" : /\s/.test(c) ? "\\s" : escape(c))).join("")}(?![\\p{L}\\p{N}])`, "iu");

const valuePattern = (value: string) =>
  finder(`(?<![\\p{L}\\p{N}])${value.split(/\s+/).map(escape).join("\\s+")}(?![\\p{L}\\p{N}])`, "iu");

/** An empty entry would match everywhere. */
const usable = (entries: string[]) => entries.map((entry) => entry.trim()).filter(Boolean);

/** Prepares the patterns, and returns a search for every match in a text. Matches may overlap. */
export function detector(options: DetectOptions): (text: string) => Span[] {
  const { kinds } = options;
  const ids = usable(options.patterns).map(idPattern);
  const values = usable(options.values).map(valuePattern);
  const hosts = hostPatterns(usable(options.domains.map((domain) => domain.trim().replace(/^\.+|\.+$/g, ""))));
  return (text) => {
    const found: Span[] = [];
    if (kinds.sensitive) for (const value of values) found.push(...matches(text, value, "sensitive"));
    if (kinds.credential) for (const pattern of CREDENTIALS) found.push(...matches(text, pattern, "credential"));
    // In `scheme://user:password@host` the end of the address looks like an email address.
    if (kinds.email && text.includes("@")) found.push(...[...matches(text, EMAIL, "email")].filter(({ start }) => !/:\/\/[^\s/@]*:$/.test(text.slice(Math.max(0, start - 100), start))));
    if (kinds.url) found.push(...internalAddresses(text, hosts));
    if (kinds.ip) found.push(...ipAddresses(text));
    if (kinds.identifier) {
      found.push(...matches(text, LABELLED_ID, "identifier"));
      for (const id of ids) found.push(...matches(text, id, "identifier"));
    }
    if (kinds.phone) found.push(...phoneNumbers(text));
    return found;
  };
}
export const detect = (text: string, options: DetectOptions): Span[] => detector(options)(text);

/** Joins overlapping spans, so that no part of either is left behind. The most serious one gives the kind. */
export function mergeSpans(spans: Span[]): Span[] {
  const merged: Span[] = [];
  for (const span of spans.toSorted((a, b) => a.start - b.start || b.end - a.end)) {
    const last = merged.at(-1);
    if (!last || span.start >= last.end) {
      merged.push({ ...span });
      continue;
    }
    last.end = Math.max(last.end, span.end);
    if (SEVERITY.indexOf(span.kind) < SEVERITY.indexOf(last.kind)) last.kind = span.kind;
  }
  return merged;
}

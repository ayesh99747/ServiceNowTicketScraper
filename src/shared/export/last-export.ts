import type { Selection } from "../activity/activity-filter.ts";
import type { ChatId } from "../chats.ts";
import { digest } from "../digest.ts";
import { includedAttachments, includedFields } from "./export.ts";
import { know } from "../activity/pairing.ts";
import { includesActivity, type TablePreferences } from "../preferences.ts";
import type { Finding } from "../privacy/redact.ts";
import { read, remove, write } from "../storage.ts";
import type { RecordSnapshot } from "../types.ts";

/** What to export: all that is selected, or only the part of it that was not exported before. */
export type Scope = "all" | "changes" | "activity" | "fields";

/**
 * What was exported of a record, to tell later what is new. Holds fingerprints and never the text, and
 * is only ever kept in session storage, which Chrome holds in memory: the popup closes when a chat
 * opens, so its own memory would not last until it is needed.
 */
export interface LastExport {
  /** Mixed into every fingerprint, so that they mean nothing outside this one. */
  salt: string;
  /** Which record this is about. */
  record: string;
  at: number;
  /** Where it went, once it has. */
  to?: ChatId | "clipboard";
  /** By field name. */
  fields: Record<string, string>;
  entries: string[];
  files: string[];
  /** The placeholder each redacted value was given, so that it means the same in the next export. */
  tokens: Record<string, string>;
}

/** The parts of the current record that were not exported before. */
export interface Changes {
  scope: Exclude<Scope, "all">;
  since: Date;
  fields: ReadonlySet<string>;
  /** By position, as are the files. */
  entries: ReadonlySet<number>;
  files: ReadonlySet<number>;
}

/** What is selected of a record, as fingerprints. Goes by the record as read, so that turning redaction on changes nothing. */
function contentsOf(record: RecordSnapshot, prefs: TablePreferences, salt: string) {
  const print = (...parts: unknown[]) => digest(salt + JSON.stringify(parts));
  const keepChanges = includesActivity(prefs, "field_change");
  const seen = new Map<string, number>();
  return {
    // Empty ones too, since a field that was cleared has changed. One that is not loaded says nothing.
    fields: new Map(includedFields(record, prefs).filter((field) => !field.unread).map(({ name, value }) => [name, print(name, value)])),
    entries: record.activity.entries.map((entry) => {
      const { whole } = know(keepChanges ? entry : { ...entry, changes: [] });
      // The page's own identifier, where it gives one, tells a new entry from an old one that said the same.
      const base = print(entry.kind, whole, ...(entry.id ? [entry.id] : []));
      const count = (seen.get(base) ?? 0) + 1;
      seen.set(base, count);
      return `${base}:${count}`; // Two that say the same stay two.
    }),
    files: includedAttachments(record, prefs).map(({ name, size }) => print(name, size)),
  };
}

export const isOf = (last: LastExport, identity: string) => last.record === digest(last.salt + identity);

export function changesSince(last: LastExport, scope: Changes["scope"], record: RecordSnapshot, prefs: TablePreferences): Changes {
  const { fields, entries, files } = contentsOf(record, prefs, last.salt);
  const [sentEntries, sentFiles] = [new Set(last.entries), new Set(last.files)];
  const unsent = (prints: string[], sent: ReadonlySet<string>) => new Set(prints.flatMap((print, i) => (sent.has(print) ? [] : [i])));
  return {
    scope,
    since: new Date(last.at),
    fields: new Set([...fields].filter(([name, print]) => last.fields[name] !== print).map(([name]) => name)),
    entries: unsent(entries, sentEntries),
    files: unsent(files, sentFiles),
  };
}

export interface Exported {
  record: RecordSnapshot;
  /** Tells the record apart from any other. */
  identity: string;
  prefs: TablePreferences;
  selection: Selection;
  scope: Scope;
  /** Those whose value the text holds or replaces. */
  findings: Finding[];
  at: Date;
}

/** The entire record starts anew. Anything less adds to what was exported before it. */
export function remember({ record, identity, prefs, selection, scope, findings, at }: Exported, before: LastExport | null): LastExport {
  const salt = before?.salt ?? crypto.randomUUID();
  const base = scope === "all" ? null : before;
  const { fields, entries, files } = contentsOf(record, prefs, salt);
  return {
    salt,
    record: digest(salt + identity),
    at: at.getTime(),
    fields: { ...base?.fields, ...(scope !== "activity" && Object.fromEntries(fields)) },
    entries: [...new Set([...(base?.entries ?? []), ...(scope === "fields" ? [] : entries.filter((_, i) => selection.chosen.has(i)))])],
    files: [...new Set([...(base?.files ?? []), ...(scope === "all" || scope === "changes" ? files : [])])],
    tokens: { ...base?.tokens, ...Object.fromEntries(findings.filter(({ kept }) => !kept).map(({ key, token }) => [digest(salt + key), token])) },
  };
}

/** Changes whenever anything that could be exported does. */
export const markOf = ({ fields, activity, attachments }: RecordSnapshot) =>
  digest(JSON.stringify([fields.map(({ name, value, unread }) => [name, value, unread]), activity.entries.map((entry) => [entry.id, know(entry).whole]), attachments]));

/** One for each tab, since that is where the user goes on with a record. */
const PREFIX = "lastExport:";
export const lastExportKey = (tabId: number) => PREFIX + tabId;
export const loadLast = async (tabId: number) => ((await read<Record<string, LastExport>>("session", lastExportKey(tabId)))[lastExportKey(tabId)] ?? null);
export const saveLast = (tabId: number, last: LastExport) => write("session", { [lastExportKey(tabId)]: last });
export const forgetLast = (tabId: number) => remove("session", lastExportKey(tabId));

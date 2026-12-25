import { readDates, wallClock } from "./chronology.ts";
import { includesActivity, type TablePreferences } from "../preferences.ts";
import type { ActivityEntry, RecordSnapshot } from "../types.ts";

/** What narrows this one record. Never saved, since names, words and entries come from the record. */
export interface Narrowing {
  author: string | null;
  /** Separated by commas. An entry needs only one of them. */
  keywords: string;
  /** Entries ticked or unticked by hand, by their `key`. These win over every filter but the type. */
  picks: ReadonlyMap<string, boolean>;
}
export const noNarrowing = (): Narrowing => ({ author: null, keywords: "", picks: new Map() });

export interface Selection {
  /** Positions of the entries of the chosen types, which the filters then choose from. */
  candidates: number[];
  /** Positions of the entries to export. */
  chosen: ReadonlySet<number>;
  /** What the export says about the filters. Never the author or the keywords, which redaction would not see here. */
  applied: string[];
  /** For the user, where a filter could not do what it says. */
  notes: string[];
}

const DAY = 86_400_000;
const DAYS = { "1d": 1, "7d": 7, "30d": 30, "90d": 90 } as const;

const words = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Names that no person has. "System Administrator" is not among them, because people do work under that
 * account, and an unknown author is not taken for a machine either.
 */
const MACHINE = /^(?:system|servicenow|virtual agent|mid[ ._-]?server.*|svc[ ._-].*|.*\b(?:integration|automation|service account|workflow|scheduler|monitoring)\b.*)$/i;
export const isAutomated = ({ author }: ActivityEntry) => MACHINE.test(author.trim());

/** Machines repeat themselves with new numbers, such as "Disk at 91%". From a person, only the very same words count. */
function repeatKey(entry: ActivityEntry): string | null {
  const said = words(JSON.stringify([entry.text, entry.changes]));
  if (isAutomated(entry)) return JSON.stringify([entry.kind, entry.author, said.replace(/\d+/g, "#")]);
  return entry.text ? JSON.stringify([entry.kind, entry.author, said]) : null;
}

/** Labels of the fields whose changes matter most, in the user's language where the form shows them. In lower case. */
export interface Watched {
  assignment: string[];
  priority: string[];
  state: string[];
}
const WATCHED: Record<keyof Watched, { names: string[]; labels: string[] }> = {
  assignment: { names: ["assigned_to", "assignment_group"], labels: ["assigned to", "assignment group"] },
  priority: { names: ["priority"], labels: ["priority"] },
  state: { names: ["state", "incident_state", "problem_state"], labels: ["state", "incident state", "problem state"] },
};
export function watchedIn(fields: RecordSnapshot["fields"]): Watched {
  const labelsOf = ({ names, labels }: { names: string[]; labels: string[] }) => [...new Set([...labels, ...fields.filter(({ name }) => names.includes(name)).map(({ label }) => words(label))])];
  return { assignment: labelsOf(WATCHED.assignment), priority: labelsOf(WATCHED.priority), state: labelsOf(WATCHED.state) };
}
/** Whether an entry says that one of these fields changed. */
export const changesField = ({ kind, changes, text }: ActivityEntry, labels: string[]): boolean =>
  changes.some(({ field }) => labels.includes(words(field))) ||
  // Workspaces show field changes as plain lines.
  (kind === "field_change" && text.split("\n").map(words).some((line) => labels.some((label) => line === label || line.startsWith(`${label}:`) || line.startsWith(`${label} `))));

/** Position of the last entry that changed who the record is assigned to, or -1. */
function lastReassignment({ fields, activity }: RecordSnapshot): number {
  const { assignment } = watchedIn(fields);
  return activity.entries.findLastIndex((entry) => changesField(entry, assignment));
}

const CUSTOMER = ["caller_id", "requested_for", "opened_for", "contact", "consumer"];
const customersOf = ({ fields }: RecordSnapshot) =>
  new Set(fields.filter(({ name, value, unread }) => CUSTOMER.includes(name) && value && !unread).map(({ value }) => words(value)));

/** Which entries are in the period, or null for all of them. */
function inPeriod(record: RecordSnapshot, since: TablePreferences["activityFilter"]["since"], now: Date): { keeps: ((position: number) => boolean) | null; applied?: string; note?: string } {
  const { entries } = record.activity;
  if (since === "all" || !entries.length) return { keeps: null };
  if (since === "reassigned") {
    const from = lastReassignment(record);
    if (from < 0) return { keeps: null, note: "No reassignment was found in the loaded activity, so nothing was left out by date." };
    return { keeps: (i) => i >= from, applied: "Since the last reassignment" };
  }
  if (since === "customer") {
    const customers = customersOf(record);
    if (!customers.size) return { keeps: null, note: "The form does not show who the customer is, so nothing was left out by date." };
    const from = entries.findLastIndex(({ kind, author }) => kind === "comment" && customers.has(words(author)));
    if (from < 0) return { keeps: null, note: "No comment from the customer was found in the loaded activity, so nothing was left out by date." };
    return { keeps: (i) => i >= from, applied: "Since the last customer response" };
  }
  const dates = readDates(entries.map(({ timestamp }) => timestamp), now);
  if (!dates) return { keeps: null, note: "The dates on this record can be read in more than one way, so the date range was not applied." };
  const from = wallClock(now) - DAYS[since] * DAY;
  const undated = dates.filter((date) => date === null).length;
  return {
    keeps: (i) => dates[i] == null || dates[i]! >= from,
    applied: since === "1d" ? "Last 24 hours" : `Last ${DAYS[since]} days`,
    ...(undated && { note: `${undated} ${undated === 1 ? "entry has" : "entries have"} no readable date and ${undated === 1 ? "is" : "are"} not left out by the date range.` }),
  };
}

/** Works on the record as read, before redaction, which would hide the names and words to look for. */
export function selectEntries(record: RecordSnapshot, prefs: TablePreferences, { author, keywords, picks }: Narrowing, now: Date): Selection {
  const { entries } = record.activity;
  const filter = prefs.activityFilter;
  const keepChanges = includesActivity(prefs, "field_change");
  const candidates = entries.flatMap((entry, i) =>
    // A comment made together with an update lists the changed fields too.
    includesActivity(prefs, entry.kind) && (keepChanges || entry.text || !entry.changes.length) ? [i] : [],
  );
  const applied: string[] = [];
  const notes: string[] = [];
  let left = candidates;
  const keep = (test: (entry: ActivityEntry, position: number) => boolean, description: string) => {
    left = left.filter((i) => test(entries[i]!, i));
    applied.push(description);
  };

  const period = inPeriod(record, filter.since, now);
  if (period.keeps) keep((_, i) => period.keeps!(i), period.applied!);
  if (period.note) notes.push(period.note);
  if (author !== null) keep((entry) => entry.author === author, "One author");
  const wanted = keywords.split(",").map(words).filter(Boolean);
  if (wanted.length) {
    keep((entry) => {
      const said = words([entry.text, ...(keepChanges ? entry.changes.map(({ field, change }) => `${field} ${change}`) : [])].join(" "));
      return wanted.some((word) => said.includes(word));
    }, "Entries with certain keywords");
  }
  if (filter.onlyWithFiles) keep((entry) => !!entry.files, "Only entries with attachments");
  if (filter.hideAutomated) keep((entry) => !isAutomated(entry), "Without automated entries");
  if (filter.hideRepeats) {
    const latest = new Map(left.map((i) => [repeatKey(entries[i]!), i]));
    keep((entry, i) => {
      const key = repeatKey(entry);
      return key === null || latest.get(key) === i;
    }, "Only the latest of repeated entries");
  }
  if (filter.limit) {
    left = left.slice(-filter.limit);
    applied.push(filter.limit === 1 ? "Latest entry" : `Latest ${filter.limit} entries`);
  }

  const chosen = new Set(left);
  for (const i of candidates) {
    const pick = picks.get(entries[i]!.key!);
    if (pick === true) chosen.add(i);
    if (pick === false) chosen.delete(i);
  }
  if (chosen.size !== left.length || left.some((i) => !chosen.has(i))) applied.push("Some entries chosen one by one");
  return { candidates, chosen, applied, notes };
}

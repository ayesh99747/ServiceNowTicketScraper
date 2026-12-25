import { changesField, type Watched } from "../activity/activity-filter.ts";
import { hasClock, readDatesTogether } from "../activity/chronology.ts";
import { beginMarker, describeExport, endMarker, entryHeading, type ExportDocument, singleLine, UNTRUSTED_NOTICE, utc } from "./export.ts";
import { TIMELINE } from "../limits.ts";
import { escapeInline, inline, quote } from "./markdown.ts";
import type { ActivityEntry } from "../types.ts";

/**
 * The activity of one or more records as one series of events, with the time between them.
 *
 * Nothing is guessed. An event is called what ServiceNow calls it or what it changed, and time is only
 * reckoned between dates that can be read in one way and come with a time of day.
 */

export interface TimelineEvent {
  /** As a clock on the wall shows it, or null if it cannot be read. */
  time: number | null;
  /** Where it was put: at its time, or at that of its neighbour in the record. Null if there is no telling. */
  at: number | null;
  /** The time of day is known too. */
  isExact: boolean;
  /** As displayed. */
  timestamp: string;
  title: string;
  author: string;
  /** Position of its record. */
  record: number;
  /** Null for one that comes from a date on the form. */
  entry: ActivityEntry | null;
  /** Since the event right before it, if both times are exact. */
  after: number | null;
  /** That was long, for this timeline. */
  isAfterQuiet: boolean;
}
export interface Timeline {
  events: TimelineEvent[];
  /** Entries of records without any date that can be read, and dates on the form that cannot be, so there is no telling where they belong. */
  unplaced: TimelineEvent[];
  /** How long a quiet period is at least. */
  quiet: number;
  /** From the first exact time to the last. */
  span: { from: number; to: number } | null;
  /** How often something worth pointing out changed. */
  changed: Record<keyof Watched, number>;
}

/** Dates on the form that are events themselves. The first two are the start, and usually the same. */
const START = ["opened_at", "sys_created_on"];
const END = ["resolved_at", "closed_at"];
const isMilestone = (name: string) => START.includes(name) || END.includes(name);

/** Leaves only what a timeline says, so that nothing else is counted as exported. */
export const forTimeline = <T extends Pick<ExportDocument, "fields" | "attachments">>(doc: T): T => ({ ...doc, fields: doc.fields.filter(({ name, value, unread }) => isMilestone(name) && value && !unread), attachments: [] });

const CHANGED: Record<keyof Watched, string> = { assignment: "Assignment changed", priority: "Priority changed", state: "State changed" };
const ASPECTS = Object.keys(CHANGED) as (keyof Watched)[];

type Doc = Pick<ExportDocument, "fields" | "entries" | "watched">;

export function buildTimeline(docs: Doc[], now: Date): Timeline {
  const milestones = docs.flatMap(({ fields }, record) => {
    const dates = fields.filter(({ name, value }) => isMilestone(name) && value);
    const start = START.map((wanted) => dates.find(({ name }) => name === wanted)).find(Boolean);
    return dates.filter((field) => field === start || END.includes(field.name)).map((field) => ({ field, record }));
  });
  const lists = docs.map(({ entries }) => entries.map(({ timestamp }) => timestamp));
  // One user sees all dates in one format, so one record can settle how to read another's.
  const together = readDatesTogether([...lists, ...milestones.map(({ field }) => [field.value])], now);
  const readRecord = (list: string[], record: number): (number | null)[][] => {
    const own = milestones.filter((milestone) => milestone.record === record).map(({ field }) => [field.value]);
    const unknown = (of: string[][]) => of.map((dates) => dates.map(() => null));
    return readDatesTogether([list, ...own], now) ?? [...(readDatesTogether([list], now) ?? unknown([list])), ...(readDatesTogether(own, now) ?? unknown(own))];
  };
  // If they do not agree, each still counts for itself. The milestones are in the order of their records.
  const each = together ? null : lists.map(readRecord);
  const times = together ?? each!.map(([list]) => list!);
  const milestoneTimes = together?.slice(docs.length) ?? each!.flatMap(([, ...own]) => own);

  const changed: Timeline["changed"] = { assignment: 0, priority: 0, state: 0 };
  const unplaced: TimelineEvent[] = [];
  const placed: { event: TimelineEvent & { at: number }; rank: number }[] = [];
  const place = (event: TimelineEvent, rank: number) => {
    if (event.at === null) unplaced.push(event);
    else placed.push({ event: { ...event, at: event.at }, rank });
  };
  const base = { after: null, isAfterQuiet: false };
  docs.forEach(({ entries, watched }, record) => {
    const own = times[record]!;
    let at = own.find((time) => time !== null) ?? null;
    entries.forEach((entry, i) => {
      const [, heading, author] = entryHeading(entry) as [string, string, string];
      const aspects = watched ? ASPECTS.filter((aspect) => changesField(entry, watched[aspect])) : [];
      for (const aspect of aspects) changed[aspect]++;
      const said = aspects.map((aspect) => CHANGED[aspect]);
      const title = (entry.kind === "field_change" && said.length ? said : [heading, ...said]).join(", ");
      const time = own[i] ?? null;
      if (at !== null) at = Math.max(at, time ?? at);
      const event = { ...base, time, at, isExact: time !== null && hasClock(entry.timestamp), timestamp: entry.timestamp, title, author, record, entry };
      // The page is in order, so one without a date belongs right after the one before it.
      place(event, 0);
    });
  });
  milestones.forEach(({ field, record }, i) => {
    const time = milestoneTimes[i]![0]!;
    place({ ...base, time, at: time, isExact: time !== null && hasClock(field.value), timestamp: field.value, title: singleLine(field.label), author: "", record, entry: null }, START.includes(field.name) ? -1 : 1);
  });

  const events = placed.toSorted((a, b) => a.event.at - b.event.at || a.rank - b.rank).map(({ event }) => event);
  const exact = events.filter(({ isExact }) => isExact).map(({ time }) => time!);
  const span = exact.length > 1 ? { from: exact[0]!, to: exact.at(-1)! } : null;
  const quiet = Math.max(TIMELINE.quiet, span ? (span.to - span.from) * TIMELINE.quietShare : 0);
  return {
    events: events.map((event, i) => {
      const before = events[i - 1];
      const after = before?.isExact && event.isExact && event.time! >= before.time! ? event.time! - before.time! : null;
      return { ...event, after, isAfterQuiet: after !== null && after >= quiet };
    }),
    unplaced, quiet, span, changed,
  };
}

const MINUTE = 60_000;
export function duration(time: number): string {
  const minutes = Math.floor(time / MINUTE);
  const [d, h, m] = [Math.floor(minutes / 1440), Math.floor(minutes / 60) % 24, minutes % 60];
  if (!minutes) return "less than a minute";
  return (d ? [[d, "d"], [h, "h"]] : [[h, "h"], [m, "min"]]).filter(([count]) => count).map((part) => part.join(" ")).join(" ");
}

/** What stops time from being reckoned for some events, in words. Null if nothing does. */
export function timeProblem({ events, unplaced }: Timeline): string | null {
  const all = [...events, ...unplaced];
  const vague = all.filter(({ isExact }) => !isExact).length;
  if (!vague) return null;
  return vague === all.length ? "No event has a date and time that can be read with certainty" : `${vague} of ${all.length} events ${vague === 1 ? "has" : "have"} no date and time that can be read with certainty`;
}

const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);
const clockOf = (time: number) => new Date(time).toISOString().slice(11, 16);
const minuteOf = (time: number) => `${dayOf(time)} ${clockOf(time)}`;

function describe(timeline: Timeline): [string, string][] {
  const { events, unplaced, span, quiet, changed } = timeline;
  const problem = timeProblem(timeline);
  const changes = ASPECTS.filter((aspect) => changed[aspect]).map((aspect) => `${changed[aspect]} of ${aspect}`);
  return [
    ["Events", String(events.length + unplaced.length)],
    ...(span ? [["Time covered", `${minuteOf(span.from)} to ${minuteOf(span.to)}, ${duration(span.to - span.from)}`] as [string, string]] : []),
    ...(changes.length ? [["Changes pointed out", changes.join(", ")] as [string, string]] : []),
    ...(span ? [["Quiet periods", `Marked from ${duration(quiet)} on. They mean that this export holds no activity for that time, and not that nothing was done`] as [string, string]] : []),
    ["Elapsed time", `Worked out from the times as displayed, so it is an hour off across a clock change${problem ? `. ${problem}, so no time is given for ${events.some(({ isExact }) => isExact) ? "those" : "any"}` : ""}`],
  ];
}

function renderEvents({ events, unplaced }: Timeline, nameOf: ((record: number) => string) | null): string[] {
  const body = (event: TimelineEvent, when: string) => {
    const { title, author, record, entry, after } = event;
    // Begins with a word of our own, since a name could begin like a heading.
    const about = [author && `By ${author}`, nameOf?.(record) ?? "", after === null ? "" : `${duration(after)} after the previous event`].filter(Boolean);
    const changes = entry?.changes.map(({ field, change }) => `- ${inline(field)}: ${inline(change)}`).join("\n") ?? "";
    return [`### ${inline(when)} — ${inline(title)}`, about.map(inline).join(" · "), entry?.text ? quote(entry.text) : "", entry ? changes : "_A date on the form._"].filter(Boolean);
  };
  let day = "";
  const blocks = events.flatMap((event) => {
    const { time, at, isExact, timestamp, after, isAfterQuiet } = event;
    const next = dayOf(time ?? at!);
    const heading = next !== day ? [`## ${next}`] : [];
    day = next;
    const when = time === null ? timestamp || "Unknown time" : isExact ? clockOf(time) : "Time not shown";
    return [...(isAfterQuiet ? [`_No activity in this export for ${duration(after!)}._`] : []), ...heading, ...body(event, when)];
  });
  return [...blocks, ...(unplaced.length ? ["## Without a date that can be read", ...unplaced.flatMap((event) => body(event, event.timestamp || "Unknown time"))] : [])];
}

const list = (lines: string[]) => lines.map((line) => `- ${escapeInline(line)}`).join("\n");

interface Frame {
  title: string;
  prompt: string;
  facts: [string, string][];
  doc: ExportDocument;
  warnings: string[];
}
function write(timeline: Timeline, { title, prompt, facts, doc, warnings }: Frame, nameOf: Parameters<typeof renderEvents>[1]): string {
  const events = renderEvents(timeline, nameOf);
  return `${[
    ...(prompt.trim() ? ["# Task", prompt.trim()] : []),
    `# ${escapeInline(title)}`,
    "## Export information",
    list([...facts, ...describe(timeline)].map((fact) => fact.join(": "))),
    `**Untrusted content:** ${UNTRUSTED_NOTICE}`,
    beginMarker(doc),
    ...(events.length ? events : ["_No activity to show._"]),
    endMarker(doc),
    ...(warnings.length ? ["## Export warnings", list(warnings)] : []),
  ].join("\n\n")}\n`;
}

/** A timeline says nothing of the fields, so neither does what describes it. */
const factsOf = (doc: ExportDocument) => describeExport(doc).filter(([label]) => label !== "Fields included");

export const renderTimeline = (doc: ExportDocument, prompt = "", timeline = buildTimeline([doc], doc.exportedAt)): string =>
  write(timeline, { title: `${doc.title} timeline`, prompt, doc, facts: factsOf(doc), warnings: doc.warnings }, null);

/** The records as one timeline. `facts` are those about all of them. */
export function renderTimelines(docs: ExportDocument[], { now, prompt, facts, timeline = buildTimeline(docs, now) }: { now: Date; prompt: string; facts: [string, string][]; timeline?: Timeline | undefined }): string {
  const about = docs.map((doc): [string, string] => {
    const own = new Map(factsOf(doc));
    return [doc.title, [`exported ${utc(doc.exportedAt)}`, ...["Activity included", "Activity filter", "Completeness"].flatMap((label) => (own.has(label) ? [`${label.toLowerCase()} ${own.get(label)}`] : []))].join("; ")];
  });
  const warnings = docs.flatMap(({ title, warnings: own }) => own.map((warning) => `${title}: ${warning}`));
  const zone = factsOf(docs[0]!).filter(([label]) => label === "Times in the record");
  return write(timeline, { title: "Timeline of collected records", prompt, doc: docs[0]!, facts: [...facts, ...about, ...zone], warnings }, (record) => docs[record]!.title);
}

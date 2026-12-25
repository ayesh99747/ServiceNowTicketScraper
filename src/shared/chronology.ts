/**
 * Puts activity entries in chronological order.
 *
 * Timestamps are shown in each user's own date format, so 03/04 can be March or April. Rather than
 * guess per entry, we look for the reading under which the whole list runs in one direction. The page
 * is always in time order, so this settles nearly every case, and we say so when it does not.
 */

const FORMATS = ["ymd", "dmy", "mdy", "named-month"] as const;
export type DateFormat = (typeof FORMATS)[number];

export interface Chronology {
  /** Indices into the input, oldest first. */
  order: number[];
  /** False when the order relies on ServiceNow's newest-first default rather than on timestamps. */
  certain: boolean;
  /** The format that explained the timestamps, if one did. */
  format: DateFormat | null;
}

export function parseTimestamp(text: string, format: DateFormat): number | null {
  if (format === "named-month") {
    // Date.parse accepts almost anything numeric, so insist on a month name.
    const time = /[a-z]{3}/i.test(text.replace(/\b[ap]m\b/gi, "")) ? Date.parse(text) : NaN;
    return Number.isNaN(time) ? null : time;
  }
  const date = /(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})/.exec(text);
  if (!date) return null;
  const [a, b, c] = [Number(date[1]), Number(date[2]), Number(date[3])];
  const yearFirst = date[1]!.length === 4;
  if (yearFirst !== (format === "ymd")) return null;
  let [year, month, day] = format === "ymd" ? [a, b, c] : format === "dmy" ? [c, b, a] : [c, a, b];
  if (year < 100) year += 2000;

  const time = /(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([ap])?/i.exec(text.slice(date.index + date[0].length));
  let hour = Number(time?.[1] ?? 0);
  const meridiem = time?.[4]?.toLowerCase();
  if (meridiem) hour = (hour % 12) + (meridiem === "p" ? 12 : 0);

  const value = new Date(Date.UTC(year, month - 1, day, hour, Number(time?.[2] ?? 0), Number(time?.[3] ?? 0)));
  return value.getUTCMonth() === month - 1 && value.getUTCDate() === day ? value.getTime() : null;
}

/** A date as a clock on this computer's wall shows it, in the same terms as `parseTimestamp`. */
export const wallClock = (date: Date) =>
  Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds());

/** No two time zones are further apart. */
const ZONES_APART = 26 * 3_600_000;

/**
 * The time of each entry, listed oldest first, or null where one has no date, such as "2h ago". Null
 * altogether if the dates can be read in more than one way, even knowing that none is in the future.
 */
export const readDates = (timestamps: string[], now: Date): (number | null)[] | null => readDatesTogether([timestamps], now)?.[0] ?? null;

/** The same for several lists whose dates are all in one format, so that one can settle how to read another. */
export function readDatesTogether(lists: string[][], now: Date): (number | null)[][] | null {
  const timestamps = lists.flat();
  const read = (text: string, format: DateFormat) => {
    const time = parseTimestamp(text, format);
    return time !== null && format === "named-month" ? wallClock(new Date(time)) : time;
  };
  const isDated = timestamps.map((text) => FORMATS.some((format) => read(text, format) !== null));
  const latest = wallClock(now) + ZONES_APART;
  const readings = FORMATS.map((format) => timestamps.map((text, i) => (isDated[i] ? read(text, format) : null)))
    .filter((times) => times.every((time, i) => !isDated[i] || (time !== null && time <= latest)));
  const split = (times: (number | null)[]) => {
    let from = 0;
    return lists.map(({ length }) => times.slice(from, (from += length)));
  };
  const inOrder = readings.filter((times) => {
    return split(times).every((list) => {
      const known = list.filter((time) => time !== null);
      return known.every((time, i) => !i || time >= known[i - 1]!);
    });
  });
  const [first, ...others] = inOrder.length ? inOrder : readings;
  return first && others.every((times) => times.every((time, i) => time === first[i])) ? split(first) : null;
}

/** Whether a date comes with a time of day. Without one it would pass for midnight. */
export const hasClock = (timestamp: string) => /\d{1,2}[:.]\d{2}/.test(timestamp.replace(/\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/, ""));

export function resolveChronology(timestamps: string[]): Chronology {
  const indices = timestamps.map((_, i) => i);
  const newestFirst = indices.toReversed();

  const readings = FORMATS.flatMap((format) => {
    const times = timestamps.map((t) => parseTimestamp(t, format));
    if (!times.length || times.includes(null)) return [];
    const values = times as number[];
    const rises = values.some((t, i) => i > 0 && t > values[i - 1]!);
    const falls = values.some((t, i) => i > 0 && t < values[i - 1]!);
    return [{ format, values, rises, falls }];
  });
  if (timestamps.length < 2) {
    // One date can fit two formats, in which case the format is unknown.
    return { order: indices, certain: true, format: readings.length === 1 ? readings[0]!.format : null };
  }

  const falling = readings.filter((r) => !r.rises);
  const rising = readings.filter((r) => r.rises && !r.falls);
  const only = (matches: typeof readings) => (matches.length === 1 ? matches[0]!.format : null);
  if (falling.length) {
    const certain = !rising.length;
    return { order: newestFirst, certain, format: certain ? only(falling) : null };
  }
  if (rising.length) return { order: indices, certain: true, format: only(rising) };

  // The page is not in one direction. Sort, provided there is only one way to read the dates.
  if (readings.length === 1) {
    const { values, format } = readings[0]!;
    return { order: newestFirst.toSorted((x, y) => values[x]! - values[y]!), certain: true, format };
  }
  return { order: newestFirst, certain: false, format: null };
}

/** Every wait and limit that is a judgement rather than a fact, in one place. Times are in milliseconds. */

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** Reading a page as it changes. */
export const READING = {
  /** Quiet time to wait for after a change. */
  settle: 200,
  /** Longest to wait for that, since some pages never stop changing. */
  longestWait: 1 * SECOND,
  /** Before looking again when there is no record yet, or a frame has gone. */
  lookAgain: 1.5 * SECOND,
};

/** Load the rest. The popup and README say it runs for a minute at most. */
export const LOADING = {
  total: 1 * MINUTE,
  /** For one part of the page to appear after scrolling to it. */
  part: 1.5 * SECOND,
  poll: 50,
  /** Some listed parts never load. Give up on that part of the page after this many in a row. */
  missesInARow: 3,
};

/** Bringing a record to a chat. */
export const CHAT = {
  /** Between looks for the chat box. */
  poll: 400,
  /** Before a note on the page says what it is waiting for, and offers to cancel. */
  explainAfter: 4 * SECOND,
  /** Before showing it again on the same page, in case the page removed it. */
  explainAgain: 5 * SECOND,
  noteStays: 12 * SECOND,
  /** Long enough to sign in. The README says so too. */
  giveUp: 2 * MINUTE,
  /** For a chat box that is there to take a paste. Some appear seconds before the page can handle one. */
  refuses: 6 * SECOND,
  /** For the user to answer when Chrome asks for access. The record is deleted at the end of it. */
  waitForAccess: 1 * MINUTE,
};

/** What can be typed, saved or imported. */
export const SAVED = {
  nameLength: 40,
  promptLength: 20_000,
  presetsPerFile: 500,
  fieldsPerPreset: 2000,
};

/** Records put together. Chrome gives everything held in memory about 10 MB, which this must share. */
/** How long after a keystroke to draw an export again. */
export const REDRAW = 150;
export const COLLECTION = { size: 3_000_000, relationshipLength: 300 };

/** What counts as a quiet period: at least this long, and this share of the whole time. A ticket of weeks would be full of them otherwise. */
export const TIMELINE = { quiet: 60 * MINUTE, quietShare: 0.05 };

/** Shortest text to act on. Anything less would match half the record. */
export const REDACTION = {
  idFormat: 3,
  /** A sensitive value to look for elsewhere. Shorter ones, such as "Yes" or "New", are too common. */
  repeatedValue: 4,
};

/** The page structure copied for whoever maintains this. */
export const STRUCTURE = { lines: 600, depth: 60 };

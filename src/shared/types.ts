/** The interface-neutral model every adapter produces and the popup consumes. */

export interface ExtractedField {
  /** Stable identifier within the table, used to remember the user's selection. */
  name: string;
  label: string;
  /** Form section or tab the field belongs to. */
  section: string;
  /** Human-readable value. Empty when the field has no value. */
  value: string;
  /** The page lists this field but has not loaded it, so its value is unknown rather than empty. */
  unread?: boolean;
  /** Edited in a text area or rich text editor, so it holds free text even if it is short now. */
  multiline?: boolean;
}

export type ActivityKind = "comment" | "work_note" | "field_change" | "email" | "other";

export interface FieldChange {
  field: string;
  change: string;
}

export interface ActivityEntry {
  /** The page's own identifier, if it gives one. Only for telling entries apart, never exported. */
  id?: string;
  kind: ActivityKind;
  /** The type label as shown by ServiceNow, in the user's language. */
  label: string;
  author: string;
  /** As displayed: ServiceNow has already applied the user's time zone and format. */
  timestamp: string;
  text: string;
  changes: FieldChange[];
  /** Unique within the record. Given by the popup, so it is missing from what adapters return. */
  key?: string;
  /** The page shows only the start of the text. */
  shortened?: boolean;
  /** The entry has an attached file or image. */
  files?: boolean;
}

/** How many entries the page speaks of, set by interfaces that drop entries when scrolled away. */
export interface ActivityListing {
  /** The total the page states, or 0. */
  stated: number;
  /** Entries in the page now, loaded or not. */
  listed: number;
  /** Of those, how many have no content yet. */
  unloaded: number;
  /** The page leaves room for entries it does not hold, so there are more than it lists. */
  windowed: boolean;
  /** The whole list has been scrolled through while the popup was open. */
  reachedEnd?: boolean;
}

export interface ActivityHistory {
  /** False when the page has no activity stream at all. */
  present: boolean;
  loading: boolean;
  /** Entries the page lists but has not loaded. */
  unread: number;
  /** Oldest first. */
  entries: ActivityEntry[];
  /** Reasons to believe the history is incomplete or its order uncertain. */
  warnings: string[];
  /** Some of those are about missing or shortened entries, not only their order. */
  incomplete?: boolean;
  listing?: ActivityListing;
}

/** What the page says about an attached file. The file itself is never opened. */
export interface Attachment {
  name: string;
  /** As displayed, such as "12 KB". Empty if the page does not say. */
  size: string;
}

export interface RecordSnapshot {
  adapterId: string;
  table: string;
  tableLabel: string;
  /** Human-readable identifier, such as the record number. May be empty. */
  displayValue: string;
  /** Link to the record, or empty for a record that has not been saved. */
  url: string;
  /** Tells an unsaved record apart from any other, for interfaces that drop fields when scrolled away. */
  draftKey?: string;
  fields: ExtractedField[];
  /** Names of password fields, which are never read. Set by interfaces that drop fields when scrolled away. */
  withheld?: string[];
  activity: ActivityHistory;
  /** Those the page lists. None listed does not mean the record has none. */
  attachments?: Attachment[];
  /** The open tab may show only a summary, and the full form is on another. */
  partial?: boolean;
  /** Some of the form's fields may be missing, for a reason given in the warnings. */
  incomplete?: boolean;
  /** Names of fields that identify the record, beyond the usual ones. Privacy mode leaves them out. */
  identifiers?: string[];
  /** Warnings about the record itself, such as unsaved edits. */
  warnings: string[];
}

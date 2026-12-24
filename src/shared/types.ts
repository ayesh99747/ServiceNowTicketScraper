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
}

export type ActivityKind = "comment" | "work_note" | "field_change" | "email" | "other";

export interface FieldChange {
  field: string;
  change: string;
}

export interface ActivityEntry {
  kind: ActivityKind;
  /** The type label as shown by ServiceNow, in the user's language. */
  label: string;
  author: string;
  /** As displayed: ServiceNow has already applied the user's time zone and format. */
  timestamp: string;
  text: string;
  changes: FieldChange[];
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
}

export interface RecordSnapshot {
  adapterId: string;
  table: string;
  tableLabel: string;
  /** Human-readable identifier, such as the record number. May be empty. */
  displayValue: string;
  /** Link to the record, or empty for a record that has not been saved. */
  url: string;
  fields: ExtractedField[];
  /** Names of password fields, which are never read. Set by interfaces that drop fields when scrolled away. */
  withheld?: string[];
  activity: ActivityHistory;
  /** Warnings about the record itself, such as unsaved edits. */
  warnings: string[];
}

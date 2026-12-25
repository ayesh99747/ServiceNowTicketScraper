import { noNarrowing, type Narrowing } from "../shared/activity-filter.ts";
import { loadPins } from "../shared/field-tools.ts";
import type { Place } from "../shared/instances.ts";
import { loadPreferences, type TablePreferences } from "../shared/preferences.ts";
import { loadPresets, type Preset, refresh } from "../shared/presets.ts";
import { canLeaveIn, type Finding, loadRedaction, redactRecord, type RedactionPolicy, type RedactionSettings, withPolicy } from "../shared/redact.ts";
import type { RecordSnapshot } from "../shared/types.ts";

/** What the user and their organisation chose for one table on one instance. Never changed in place. */
export interface TableSettings {
  prefs: TablePreferences;
  presets: Preset[];
  /** Names of the fields listed first. */
  pinned: ReadonlySet<string>;
  redaction: RedactionSettings;
  sensitiveFields: ReadonlySet<string>;
  /** What the organisation adds to both of those. */
  policy: RedactionPolicy;
}
/** A record together with the settings that belong to it. */
export interface Current extends TableSettings {
  record: RecordSnapshot;
  place: Place;
}

export async function readSettings(place: Place): Promise<TableSettings> {
  const stored = await loadPreferences(place);
  const presets = await loadPresets(place, stored.preset?.id);
  const { settings: redaction, sensitiveFields, policy } = await loadRedaction(place);
  return { prefs: refresh(stored, presets), presets, redaction, sensitiveFields, policy, pinned: await loadPins(place) };
}

/** Repeats the last result while nothing it depends on was replaced. */
function rememberLast<A extends unknown[], R>(work: (...args: A) => R): (...args: A) => R {
  let last: { args: A; result: R } | null = null;
  return (...args) => {
    if (!last?.args.every((arg, i) => arg === args[i])) last = { args, result: work(...args) };
    return last!.result;
  };
}

/**
 * The record on screen and everything that belongs to it and to no other: its table's settings, what
 * the user left in or narrowed down, and the text ready to be copied. All of it is replaced or dropped
 * here, in one place, so that nothing of one record can end up in the export of the next.
 */
export class RecordSession {
  #record: RecordSnapshot | null = null;
  /** Host name of the page the record is on. */
  #instance = "";
  #identity = "";
  #settings: TableSettings | null = null;
  /** Goes up when settings being read are no longer wanted. */
  #version = 0;
  #kept: ReadonlySet<string> = new Set();
  #narrowing: Narrowing = noNarrowing();
  #exported = "";
  /** Goes through every field and entry, so a choice that only affects what is exported must not repeat it. */
  #redact = rememberLast((record: RecordSnapshot, settings: RedactionSettings, marked: ReadonlySet<string>, policy: RedactionPolicy, kept: ReadonlySet<string>) =>
    redactRecord(record, withPolicy(settings, policy), new Set([...marked, ...policy.sensitiveFields]), canLeaveIn(policy) ? kept : new Set()),
  );

  /** Null without a record, and while its settings are being read. Nothing may be shown or copied then. */
  get current(): Current | null {
    if (!this.#record || !this.#settings) return null;
    return { ...this.#settings, record: this.#record, place: { table: this.#record.table, instance: this.#instance } };
  }
  get hasRecord(): boolean {
    return !!this.#record;
  }
  /** What narrows the activity of this record. Held in memory only, like the values left in. */
  get narrowing(): Narrowing {
    return this.#narrowing;
  }
  /** Exactly what is shown and copied. Empty unless it is of the current record. */
  get exported(): string {
    return this.current ? this.#exported : "";
  }
  set exported(text: string) {
    this.#exported = text;
  }

  /** Takes the latest look at the page. Says whether this is another record, or one of another table. */
  receive(record: RecordSnapshot | null, { instance, documentId }: { instance: string; documentId: string }): { isOtherRecord: boolean; isOtherTable: boolean } {
    const isOtherTable = record?.table !== this.#record?.table || instance !== this.#instance;
    this.#record = record;
    this.#instance = instance;
    if (isOtherTable) this.reloadSettings();
    if (!record) return { isOtherRecord: false, isOtherTable };
    // Two unsaved records can look the same, so the page itself counts too.
    const identity = JSON.stringify([documentId, instance, record.table, record.url || record.draftKey || record.displayValue]);
    const isOtherRecord = identity !== this.#identity;
    if (isOtherRecord) this.#forgetChoices();
    this.#identity = identity;
    return { isOtherRecord, isOtherTable };
  }

  /** For when another tab is shown, even if it turns out to hold the same record. */
  leave(): void {
    this.#record = null;
    this.#identity = "";
    this.reloadSettings();
    this.#forgetChoices();
  }

  /** Drops the settings, which `load` then has to read again. */
  reloadSettings(): void {
    this.#settings = null;
    this.#exported = "";
    this.#version++;
  }

  /**
   * Reads the settings for this record. Null if there is nothing more to do: they arrived another
   * way, or were read for a table the user has left, or before something changed them.
   */
  async load(read: (place: Place) => Promise<TableSettings>): Promise<Current | null> {
    if (!this.#record) return null;
    const version = this.#version;
    const settings = await read({ table: this.#record.table, instance: this.#instance });
    if (version !== this.#version || this.#settings || !this.#record) return null;
    this.#settings = settings;
    return this.current;
  }

  change(settings: Partial<TableSettings>): void {
    if (this.#settings) this.#settings = { ...this.#settings, ...settings };
  }
  /** Whether the record on screen is of this table. Ask again after waiting for anything. */
  isAt({ table, instance }: Place): boolean {
    return !!this.#settings && this.#record?.table === table && this.#instance === instance;
  }

  narrow(change: Partial<Narrowing>): void {
    this.#narrowing = { ...this.#narrowing, ...change };
  }
  clearNarrowing(): void {
    this.#narrowing = noNarrowing();
  }
  /** Leaves a value in, or takes it out again. */
  keep(key: string, kept: boolean): void {
    const next = new Set(this.#kept);
    if (kept) next.add(key);
    else next.delete(key);
    this.#kept = next;
  }

  /** The record as it may leave the page, which is as it is while redaction is off. */
  redacted({ record, redaction, sensitiveFields, policy }: Current): { record: RecordSnapshot; findings: Finding[] } {
    return this.#redact(record, redaction, sensitiveFields, policy, this.#kept);
  }

  #forgetChoices(): void {
    this.#kept = new Set();
    this.#narrowing = noNarrowing();
    this.#exported = "";
  }
}

export const session = new RecordSession();

import { noNarrowing, type Narrowing } from "../../shared/activity/activity-filter.ts";
import { withKeys } from "../../shared/activity/entry-keys.ts";
import { isOf, type LastExport, markOf, type Scope } from "../../shared/export/last-export.ts";
import { loadPins } from "../../shared/field-tools.ts";
import type { Place } from "../../shared/instances.ts";
import { loadPreferences, type TablePreferences } from "../../shared/preferences.ts";
import { loadPresets, type Preset, refresh } from "../../shared/presets.ts";
import { canLeaveIn, type Ledger, loadRedaction, type Redacted, redactRecord, type RedactionPolicy, type RedactionSettings, Search, withPolicy } from "../../shared/privacy/redact.ts";
import type { RecordSnapshot } from "../../shared/types.ts";
import type { RecordExport } from "./export-snapshot.ts";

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

/**
 * The record on screen and everything that belongs to it and to no other: its table's settings, what
 * the user left in or narrowed down, and the export on show. All of it is replaced or dropped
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
  /** The version being read, if any. */
  #loading: number | null = null;
  #kept: ReadonlySet<string> = new Set();
  #narrowing: Narrowing = noNarrowing();
  #snapshot: RecordExport | null = null;
  #tabId: number | null = null;
  /** What was last exported from this tab, of whichever record. */
  #last: LastExport | null = null;
  /** The same once more has been exported since, and what the record looked like then. */
  #next: { last: LastExport; mark: string } | null = null;
  #scope: Scope = "all";
  /** The record on its own, however often its page is loaded. */
  #recordId = "";
  #search = new Search();
  /** The last redaction and what it was made from. */
  #redacted: { from: unknown[]; result: Redacted } | null = null;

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
  /** The export on show. Null unless it is of the current record. */
  get snapshot(): RecordExport | null {
    return this.current && this.#snapshot;
  }
  set snapshot(taken: RecordExport | null) {
    this.#snapshot = taken;
  }
  /** The tab that is shown. */
  get tabId(): number | null {
    return this.#tabId;
  }

  /** What of this record was exported before, or null if nothing was. */
  get last(): LastExport | null {
    return this.#last && isOf(this.#last, this.#recordId) ? this.#last : null;
  }
  set last(last: LastExport | null) {
    this.#last = last;
    this.#next = null;
  }
  get recordId(): string {
    return this.#recordId;
  }
  get scope(): Scope {
    return this.last ? this.#scope : "all";
  }
  set scope(scope: Scope) {
    this.#scope = scope;
  }
  /** Everything exported so far, which is what the next export adds to. */
  get latest(): LastExport | null {
    return this.#next && isOf(this.#next.last, this.#recordId) ? this.#next.last : this.last;
  }
  knows(last: LastExport): boolean {
    return last.at === this.#last?.at || last.at === this.#next?.last.at;
  }
  /**
   * Notes that the export was made. If it was of changes only, they stay on show until the record changes
   * again. They would vanish otherwise the moment they are copied, and could not be copied again.
   * `scope` is that of the export, since the user can have chosen another, or gone to another record.
   */
  exportedAs(last: LastExport, scope: Scope): void {
    if (scope === "all" || !this.#record || !isOf(last, this.#recordId)) this.last = last;
    else this.#next = { last, mark: markOf(this.#record) };
  }

  /** Takes the latest look at the page. Says whether this is another record, or one of another table. */
  receive(record: RecordSnapshot | null, { instance, documentId }: { instance: string; documentId: string }): { isOtherRecord: boolean; isOtherTable: boolean } {
    const isOtherTable = record?.table !== this.#record?.table || instance !== this.#instance;
    const before = this.#record;
    this.#record = record;
    this.#instance = instance;
    if (isOtherTable) this.reloadSettings();
    if (!record) {
      // The choices stay, in case the page is only rebuilding the same record.
      this.#forgetText();
      return { isOtherRecord: false, isOtherTable };
    }
    // Two unsaved records can look the same, so the page itself counts too.
    const identity = JSON.stringify([documentId, instance, record.table, record.url || record.draftKey || record.displayValue]);
    const isOtherRecord = identity !== this.#identity;
    if (isOtherRecord) this.#forgetChoices();
    this.#identity = identity;
    this.#recordId = JSON.stringify([instance, record.table, record.url || [documentId, record.draftKey || record.displayValue]]);
    if (this.#next && this.#next.mark !== markOf(record)) this.last = this.#next.last;
    const earlier = isOtherRecord ? [] : (before?.activity.entries ?? []);
    this.#record = { ...record, activity: { ...record.activity, entries: withKeys(record.activity.entries, earlier) } };
    return { isOtherRecord, isOtherTable };
  }

  /** For when another tab is shown, even if it turns out to hold the same record. */
  leave(tabId: number | null = null): void {
    this.#tabId = tabId;
    this.#record = null;
    this.#identity = "";
    this.#recordId = "";
    this.last = null;
    this.reloadSettings();
    this.#forgetChoices();
  }

  /** Drops the settings, which `load` then has to read again. */
  reloadSettings(): void {
    this.#settings = null;
    this.#snapshot = null;
    this.#version++;
  }

  /**
   * Reads the settings for this record. Null if there is nothing more to do: they are being read already,
   * which will serve the latest look at the page as well, or they were read for a table the user has left,
   * or before something changed them. Rejects if they could not be read.
   */
  async load(read: (place: Place) => Promise<TableSettings>): Promise<Current | null> {
    if (!this.#record || this.#loading === this.#version) return null;
    const version = (this.#loading = this.#version);
    const isUnwanted = () => version !== this.#version || !!this.#settings || !this.#record;
    let settings: TableSettings;
    try {
      settings = await read({ table: this.#record.table, instance: this.#instance });
    } catch (error) {
      if (isUnwanted()) return null;
      throw error;
    } finally {
      if (this.#loading === version) this.#loading = null;
    }
    if (isUnwanted()) return null;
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
  redacted({ record, redaction, sensitiveFields, policy }: Current): Redacted {
    // Goes through every field and entry, so a choice that only affects what is exported must not repeat it.
    const { last } = this;
    const from = [record, redaction, sensitiveFields, policy, this.#kept, last];
    if (!this.#redacted?.from.every((part, i) => part === from[i])) {
      const marked = new Set([...sensitiveFields, ...policy.sensitiveFields]);
      const kept = canLeaveIn(policy) ? this.#kept : new Set<string>();
      this.#redacted = { from, result: redactRecord(record, withPolicy(redaction, policy), marked, kept, this.#search, last) };
    }
    return this.#redacted!.result;
  }

  /** Redacts the record as it is now, for a text of its own with its own placeholders. */
  redactor({ record, redaction, sensitiveFields, policy }: Current): (ledger: Ledger) => Redacted {
    const kept = canLeaveIn(policy) ? this.#kept : new Set<string>();
    return (ledger) => redactRecord(record, withPolicy(redaction, policy), new Set([...sensitiveFields, ...policy.sensitiveFields]), kept, undefined, ledger);
  }

  /** What was worked out from the record, before and after redaction. Nothing is lost but time. */
  #forgetText(): void {
    this.#search.clear();
    this.#redacted = null;
    this.#snapshot = null;
  }

  #forgetChoices(): void {
    this.#kept = new Set();
    this.#narrowing = noNarrowing();
    this.#scope = "all";
    this.#forgetText();
  }
}

export const session = new RecordSession();

import type { Collected } from "./collection.ts";
import { normalized } from "../privacy/redact.ts";

/** What several records have in common, field by field. Fields are matched by column name, which related tables share. */

export interface Cell {
  /** Empty if the record has no value to compare. */
  text: string;
  notLoaded: boolean;
  /** Another record has the same value. */
  shared: boolean;
}
export interface Row {
  name: string;
  label: string;
  /** In the order of the records. */
  cells: Cell[];
}
export interface Comparison {
  /** The same in every record. */
  same: Row[];
  /** The same in at least two. */
  shared: Row[];
  different: Row[];
  /** How many fields only one record has a value for. */
  single: number;
}

export function compare(records: Pick<Collected, "doc">[]): Comparison {
  const result: Comparison = { same: [], shared: [], different: [], single: 0 };
  const byName = records.map(({ doc }) => new Map(doc.fields.map((field) => [field.name, field])));
  for (const name of new Set(byName.flatMap((fields) => [...fields.keys()]))) {
    const fields = byName.map((of) => of.get(name));
    // The number differs by nature, and is what the records are listed by.
    if (fields.every((field, i) => !field?.value || field.value === records[i]!.doc.identifier)) continue;
    const values = fields.map((field) => (field && !field.unread ? normalized(field.value) : ""));
    const known = values.filter(Boolean);
    if (known.length < 2) {
      if (known.length) result.single++;
      continue;
    }
    const cells = fields.map((field, i) => ({ text: values[i] ? field!.value.trim() : "", notLoaded: !!field?.unread, shared: !!values[i] && known.filter((value) => value === values[i]).length > 1 }));
    const group = known.length === records.length && new Set(known).size === 1 ? "same" : cells.some(({ shared }) => shared) ? "shared" : "different";
    result[group].push({ name, label: fields.find(Boolean)!.label, cells });
  }
  return result;
}

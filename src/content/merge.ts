import type { RecordSnapshot } from "../shared/types.ts";
import { keepEntries } from "./adapters/workspace/history.ts";

/** Empty for an unsaved record that cannot be told apart from another one. */
export const identityOf = ({ url, draftKey }: RecordSnapshot) => url || draftKey || "";

/**
 * Some interfaces drop fields and activity entries once they are scrolled out of view. Fills those gaps from the
 * previous snapshot, provided it is of the same record.
 */
export function fillUnread(next: RecordSnapshot | null, previous: RecordSnapshot | null): RecordSnapshot | null {
  const key = next && identityOf(next);
  if (!next || !previous || !key || key !== identityOf(previous)) return next;
  const known = new Map(previous.fields.filter((field) => !field.unread).map((field) => [field.name, field]));
  // Once out of view, a password field looks like any other that has not loaded.
  const withheld = [...new Set([...(previous.withheld ?? []), ...(next.withheld ?? [])])];
  const fields = next.fields
    .filter((field) => !withheld.includes(field.name))
    .map((field) => (field.unread ? (known.get(field.name) ?? field) : field));
  const createdOn = fields.find((field) => field.name === "sys_created_on")?.value ?? "";
  const activity = keepEntries(next.activity, previous.activity, createdOn);
  // The number may be among them, and it names the record.
  return { ...next, fields, withheld, activity, displayValue: next.displayValue || previous.displayValue };
}

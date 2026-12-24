import type { RecordSnapshot } from "../../../shared/types.ts";
import { deepElements, readText, singleLine } from "../../dom.ts";
import type { ExtractionAdapter } from "../adapter.ts";
import { humanize } from "../humanize.ts";
import { extractActivity } from "./activity.ts";
import { extractFields } from "./fields.ts";
import { loadRest } from "./load-rest.ts";
import { findRecord, isOnScreen, tagOf } from "./record.ts";

function pageHeading(doc: Document): string {
  for (const el of deepElements(doc)) {
    if (tagOf(el) !== "now-record-common-header" || !isOnScreen(el)) continue;
    const heading = [...deepElements(el)].find((part) => part.matches("h1, h2, [role='heading']"));
    if (heading) return singleLine(readText(heading));
  }
  return "";
}

/** Configurable workspaces, including Service Operations Workspace. */
export const workspaceAdapter: ExtractionAdapter = {
  id: "workspace",
  loadRest,

  extract(doc): RecordSnapshot | null {
    const record = findRecord(doc);
    if (!record) return null;
    const { table, sysId, isNew } = record;
    const { fields, withheld, collapsed } = extractFields(record);
    const valueOf = (name: string) => fields.find((field) => field.name === name)?.value ?? "";

    const warnings: string[] = [];
    if (isNew) warnings.push("This record has not been saved yet.");
    if (record.hasOtherForms) warnings.push("More than one form is on screen. Check that this is the record you want.");
    if (record.formTab) warnings.push(`These fields are from the ${record.formTab.openTitle || "open"} tab, and may be only a summary. The full form is on the Details tab.`);
    if (!record.isFamiliar) warnings.push("This form's layout is not one the extension knows. If this is an Overview tab, open the tab with the record's fields. Otherwise, check the fields against the page.");
    if (collapsed.length) warnings.push(`Fields in collapsed sections are left out: ${collapsed.join(", ")}.`);

    return {
      adapterId: this.id,
      table,
      tableLabel: humanize(table),
      displayValue: valueOf("number") || pageHeading(doc),
      url: sysId && !isNew ? `${doc.location.origin}/${table}.do?sys_id=${sysId}` : "",
      fields,
      withheld,
      activity: extractActivity(record, valueOf("sys_created_on")),
      ...(record.formTab && { partial: true }),
      ...((record.formTab || !record.isFamiliar || collapsed.length) && { incomplete: true }),
      warnings,
    };
  },
};

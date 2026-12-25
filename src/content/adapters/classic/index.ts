import type { RecordSnapshot } from "../../../shared/types.ts";
import type { ExtractionAdapter } from "../adapter.ts";
import { readAttachments } from "../attachments.ts";
import { extractActivity } from "./activity.ts";
import { extractFields } from "./fields.ts";
import { findRecord } from "./record.ts";

/** The classic form (UI16 / Core UI), standalone or inside the `gsft_main` frame. */
export const classicAdapter: ExtractionAdapter = {
  id: "classic",

  extract(doc): RecordSnapshot | null {
    const record = findRecord(doc);
    if (!record) return null;
    const { fields, unsaved, createdOn } = extractFields(record);

    const warnings: string[] = [];
    if (record.isNew) warnings.push("This record has not been saved yet.");
    else if (unsaved.length) warnings.push(`The form has unsaved edits in: ${unsaved.join(", ")}.`);

    return {
      adapterId: this.id,
      table: record.table,
      tableLabel: record.tableLabel,
      displayValue: record.displayValue,
      url: record.url,
      fields,
      activity: extractActivity(record, createdOn),
      attachments: readAttachments(doc.querySelectorAll("#header_attachment_list a")),
      warnings,
    };
  },
};

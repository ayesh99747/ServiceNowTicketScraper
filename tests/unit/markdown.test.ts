import assert from "node:assert/strict";
import { test } from "node:test";
import { renderMarkdown } from "../../src/shared/markdown.ts";
import { defaultPreferences, isSelected, setAllSelected, setSelected } from "../../src/shared/preferences.ts";
import type { RecordSnapshot } from "../../src/shared/types.ts";

const record: RecordSnapshot = {
  adapterId: "classic",
  table: "incident",
  tableLabel: "Incident",
  displayValue: "INC1",
  url: "https://instance.test/incident.do?sys_id=1",
  fields: [
    { name: "state", label: "State", section: "Incident", value: "New" },
    { name: "description", label: "Description", section: "Incident", value: "One\n\n# Two" },
    { name: "close_notes", label: "Close notes", section: "Closure", value: "" },
  ],
  activity: {
    present: true,
    loading: false,
    unread: 0,
    warnings: ["Older activity has not been loaded."],
    entries: [
      { kind: "comment", label: "Additional comments", author: "Abel", timestamp: "2026-01-01", text: "Hi\nthere", changes: [] },
      { kind: "work_note", label: "Work notes", author: "Beth", timestamp: "2026-01-02", text: "Internal", changes: [] },
      { kind: "field_change", label: "Field changes", author: "Beth", timestamp: "2026-01-03", text: "", changes: [{ field: "State", change: "New" }] },
    ],
  },
  warnings: [],
};

test("renders the whole document", () => {
  assert.equal(
    renderMarkdown(record, defaultPreferences()),
    `# Incident INC1

- **Table:** incident

## Incident

- **State:** New
- **Description:**

  > One
  >
  > # Two

## Activity (oldest first)

_Note: Older activity has not been loaded._

### 1. 2026-01-01 | Abel | Additional comments (customer-facing)

> Hi
> there

### 2. 2026-01-02 | Beth | Work notes (internal)

> Internal

### 3. 2026-01-03 | Beth | Field changes

- State: New
`,
  );
});

test("leaves out what was not chosen, and says when entries were", () => {
  const base = setSelected(defaultPreferences(), "description", false);
  const output = renderMarkdown(record, { ...base, includeEmpty: true, includeLink: true, activity: { ...base.activity, work_note: false } });
  assert.ok(!output.includes("Description") && !output.includes("Internal"));
  assert.match(output, /\*\*Close notes:\*\* _\(empty\)_/);
  assert.match(output, /\*\*Link:\*\* https:\/\/instance\.test/);
  assert.match(output, /_1 loaded entry left out by the export settings\._/);
});

test("fields that appear later follow the last select or deselect all", () => {
  const none = setSelected(setAllSelected(defaultPreferences(), false), "state", true);
  assert.equal(isSelected(none, "state"), true);
  assert.equal(isSelected(none, "new_field"), false);
  assert.equal(isSelected(setAllSelected(none, true), "new_field"), true);
});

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

test("deselecting every field leaves no trace of the identifier", () => {
  const named = { ...record, fields: [...record.fields, { name: "number", label: "Number", section: "Incident", value: "INC1" }] };
  const none = setAllSelected(defaultPreferences(), false);
  assert.ok(!renderMarkdown(named, none).includes("INC1"));
  assert.ok(!renderMarkdown(named, setSelected(defaultPreferences(), "number", false)).includes("INC1"));
  assert.match(renderMarkdown(named, defaultPreferences()), /^# Incident INC1\n/);
});

test("privacy mode drops field changes wherever they appear, and admits it", () => {
  const change = [{ field: "State", change: "SECRET" }];
  const entries = [
    { ...record.activity.entries[0]!, changes: change },
    { ...record.activity.entries[0]!, text: "", changes: change },
    { ...record.activity.entries[2]!, changes: change },
    { ...record.activity.entries[0]!, kind: "other" as const, label: "Unknown", text: "SECRET" },
  ];
  const output = renderMarkdown({ ...record, activity: { ...record.activity, entries } }, { ...defaultPreferences(), privacy: true, includeLink: true });
  const numbered = { ...record, fields: [{ name: "number", label: "Number", section: "Incident", value: "INC1" }] };
  assert.ok(!renderMarkdown(numbered, { ...defaultPreferences(), privacy: true }).includes("INC1"));
  assert.ok(!/SECRET|INC1|instance\.test/.test(output));
  assert.match(output, /left out on purpose/);
  assert.match(output, /> Hi/);
  assert.match(output, /_3 loaded entries left out/);
});

test("says that history is missing when there was no stream to read", () => {
  const activity = { present: false, loading: false, unread: 0, entries: [], warnings: ["No comments were captured."] };
  const output = renderMarkdown({ ...record, activity }, defaultPreferences());
  assert.match(output, /## Activity.*\n\n_Note: No comments were captured\._\n$/);
  assert.ok(!output.includes("_No entries._"));
  const { privacy: _, ...prefs } = defaultPreferences();
  const unwanted = { ...prefs, privacy: false, activity: { comment: false, work_note: false, field_change: false, email: false, other: false } };
  assert.ok(!renderMarkdown({ ...record, activity }, unwanted).includes("Activity"));
});

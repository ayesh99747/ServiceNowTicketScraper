# Extending the extension

## How it fits together

```
popup.ts ── page-connection.ts ──(one port per frame)── content/index.ts
   │                                                         │
shared/markdown.ts, preferences.ts                  adapters/registry.ts
                                                             │
                                                     adapters/classic/
```

When the popup opens, it injects `content.js` into every frame of the tab. Each frame asks the registry for a record and reports a `RecordSnapshot`, then reports again whenever the page changes. The popup uses the visible frame with the most fields.

`RecordSnapshot`, in `src/shared/types.ts`, is the only thing the two sides share. The checklist, preferences, warnings and Markdown all work from it, so a new interface needs no changes there.

| File in `src/content/adapters/classic/` | Responsibility |
| --- | --- |
| `record.ts` | Finds the form, its table and the record's identity |
| `fields.ts` | Finds fields and decides which are visible, their labels and sections |
| `values.ts` | Reads a field's displayed value |
| `activity.ts` | Reads and classifies activity entries |
| `completeness.ts` | Looks for signs of missing history |

## Fix or add a field type

`values.ts` holds an ordered list of readers. Each returns the displayed value, `""` for an empty field, or `null` to pass to the next reader.

1. Copy the field's HTML from the page (right-click the field, then Inspect) and remove any real data.
2. Add it to `tests/fixtures/pages.ts`, with the value you expect in `tests/e2e/extraction.spec.ts`.
3. Write a reader and add it to `READERS`, above any more general reader that would claim the field first.

## Add an interface

Taking Service Operations Workspace as the example:

1. Create `src/content/adapters/workspace/index.ts`:

   ```ts
   import type { ExtractionAdapter } from "../adapter.ts";

   export const workspaceAdapter: ExtractionAdapter = {
     id: "workspace",
     extract(doc) {
       // Return null quickly when this is not a workspace record: this runs on every page change.
       return null;
     },
   };
   ```

2. Add it to `adapters` in `registry.ts`, and stop `unsupportedInterface` from reporting it.
3. Add mock pages and tests.

### Rules for adapters

- Only read. Do not click, focus, scroll or fetch, and do not keep record data between calls.
- Use stable names for `field.name`, because saved choices depend on them. Use the platform's column names where the page has them, so choices carry over between interfaces.
- Return displayed values, never a bare sys_id.
- Return entries oldest first. `resolveChronology` in `src/shared/chronology.ts` handles the date formats.
- Mark an entry `comment` only when you are sure customers can see it. Otherwise use `other`, which keeps ServiceNow's label.
- Put anything that makes the export less trustworthy in `warnings`.

### What is different about workspaces

These need confirming against a real instance:

- The page is built from nested web components, so `querySelectorAll` on the document finds almost nothing. You need a helper that also searches each element's `shadowRoot`. For closed roots, content scripts can use `chrome.dom.openOrClosedShadowRoot(element)`.
- The `MutationObserver` in `content/index.ts` does not see inside shadow roots. Observe each root you search as well, or live updates will not work.
- Several records can be open in tabs within one page. Use the one that is visible.
- Long forms and activity lists may only render what is on screen. If so, warn that the history may be incomplete.

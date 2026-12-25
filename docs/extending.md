# Extending the extension

## How it fits together

```
popup.ts ── page-connection.ts ──(one port per frame)── content/index.ts
   │                                                         │
shared/export/, preferences.ts                      adapters/registry.ts
                                                             │
                                         adapters/classic/, adapters/workspace/
```

When the popup opens, it injects `content.js` into every frame of the tab. Each frame asks the registry for a record and reports a `RecordSnapshot`, then reports again whenever the page changes. The popup uses the visible frame with the most fields.

`RecordSnapshot`, in `src/shared/types.ts`, is the only thing the two sides share. The checklist, preferences, warnings and exports all work from it, so a new interface needs no changes there.

The popup, in `src/popup`, is split by responsibility:

| File | Responsibility |
| --- | --- |
| `popup.ts` | Follows the tab, and shows its record or why there is none |
| `session/record-session.ts` | Holds the record and everything that belongs to it alone: its table's settings, the values left in, the activity filters and the export on show |
| `session/export-snapshot.ts` | Writes an export, together with everything that has to be known to use it |
| `session/last-export.ts` | Keeps what was last exported from the tab |
| `controllers/preferences-controller.ts` | Applies and saves choices: fields, options, activity and redaction |
| `controllers/preset-controller.ts` | Saves, applies, imports and exports presets |
| `controllers/export-controller.ts` | Shows the export and copies it |
| `controllers/collection-controller.ts` | Adds records to the collection of an instance, and changes what is in it |
| `view.ts` | Which part is on show: the record, a message or the collection |
| `problems.ts` | Tells the user when something went wrong |
| `components/` | Draw one part of the window each, and report what the user does |

Keep anything that belongs to one record in the session, which drops it when the record changes. `session.current` is null while settings load, and nothing may be shown or copied then. After waiting for anything, check `session.isAt(place)` before applying the result, because the user may have moved on.

`src/shared` holds what does not depend on the popup's window, by subject: `export/`, `activity/`, `privacy/`, `policy/` and `collection/`. What serves several of them, such as `storage.ts` and `types.ts`, is beside those folders.

### Using an export

Everything that shows an export or lets it out takes an `ExportSnapshot`: the preview, the summary, copying, the chats and what is remembered of it. It says which tab and record it is from, the redaction rules it was written under, and what the policies go by. It is never changed, only taken again.

- Pass the snapshot on rather than reading the session again after waiting, since the user may be on another record by then. `isOnShow` in `export-controller.ts` tells whether they are.
- While the user types, draw with `renderSoon`, but update the state at once. `exportNow` always draws first, so what is copied is never behind.
- `takeRecord` and `takeCollection` change nothing and do not touch the window, so they can be tested without a browser.
- Adding to a collection uses the snapshot's selection and rules but not its text, because a value must get the placeholder it has in the rest of the collection.
- The background script compares `rules` with the organisation's rules of the moment before it opens a chat and again before it pastes.

### Colours

All colours are at the top of `popup.css`, each with its light and dark value, and are used by name everywhere else. `tests/unit/theme.test.ts` checks that there are no others and that text stands out enough in both, so add new pairs of text and background there. Use `--control` for the edge of anything to type in or click, and `--line` only between parts. `tests/e2e/theme.spec.ts` checks that everything to click has a name and is at least 24 pixels wide and high. `theme.ts` keeps the user's choice in `localStorage`, the one exception to the rule below, because it is needed before anything is drawn.

### When something fails

Read and write storage only through `src/shared/storage.ts`, whose errors carry a message for the user. Then show it in one of three ways:

- **Nothing can be shown:** `showMessage` in `popup.ts` takes the place of the record, with **Try again** where that can help. Settings or a policy that cannot be read end up here. Never go on with defaults instead, because redaction could then be off without the user knowing.
- **The record is fine, but something else is not:** `showProblem` puts a bar on top. Save a choice that already applies with `keepSaved`, which offers to try again.
- **A form or a click failed:** say so in the form, which stays open, or with `setStatus` beside the buttons.

Waits and limits are in `src/shared/limits.ts`. The popup and README also say how long **Load the rest** runs, so change them together.

Both adapters are split the same way:

| File | Responsibility |
| --- | --- |
| `record.ts` | Finds the form, its table and the record's identity |
| `fields.ts` | Finds fields and decides which are visible, their labels and sections |
| `values.ts` | Reads a field's displayed value |
| `activity.ts` | Reads and classifies activity entries |
| `classic/completeness.ts` | Looks for signs of missing history in the classic form |
| `workspace/tabs.ts` | Finds the Details tab that belongs to a form, when another one is open |
| `workspace/history.ts` | Builds the history, and keeps entries the page drops |
| `workspace/load-rest.ts` | Scrolls through the record when the user asks |

`attachments.ts`, `journals.ts`, `history.ts` and `humanize.ts` beside them hold what the adapters share.

## Add or change an export format

`buildExport` in `src/shared/export/export.ts` decides what an export says: which fields and entries, the counts and the warnings. `markdown.ts`, `plain-text.ts` and `json.ts` beside it only decide how that is written. For a new format, add a renderer, list it in `RENDERERS` in `src/popup/session/export-snapshot.ts`, `FORMATS` in `prompts.ts` and `FORMAT_NAMES` in `output-bar.ts`, and add the option to `popup.html`.

`timeline.ts` is different: `buildTimeline` puts the entries of one or more documents in one order, and works out the time between them. `forTimeline` leaves in a document only what a timeline says, so that nothing else is counted or redacted for it. Which changes to point out is in `WATCHED` in `activity-filter.ts`.

Record text must never be able to pass for the export's own structure, and placeholders such as `[EMAIL_1]` must come through unchanged, since the preview looks for them. `code-blocks.ts` decides what looks like code. An adapter sets `multiline` on fields that hold free text, and `incomplete` when a warning means that something is missing.

## Exporting only changes

`src/shared/export/last-export.ts` turns what was exported into fingerprints, and later says which parts are not among them. It works on the record as read, before redaction. Anything new in an export that can change over time needs a fingerprint there and a filter in `buildExport`, or it will be repeated or, worse, silently missing. When in doubt, count something as changed. The record's text must never be part of what is stored.

## The collection

`src/shared/collection/collection.ts` holds each record as the `ExportDocument` it would have been exported as, already filtered and redacted, and never the `RecordSnapshot`. A field added to `ExportDocument` must therefore survive JSON, or be converted as `exportedAt` is. `mark` is a fingerprint of the whole record, to tell when the page has moved on. The collection borrows the record's frame in the popup: `record-only` and `collection-only` in `popup.html` say what differs, and `renderOutput` and `exportNow` in `export-controller.ts` serve whichever is on show. Anything that decides what may leave must hold for every record in it, as `PasteFacts` does.

## Add something to detect

`src/shared/privacy/detect.ts` finds sensitive text and `src/shared/privacy/redact.ts` replaces it. Both work on the snapshot, so they need nothing from an adapter. To detect something new, add a pattern to an existing kind, or a new entry in `KINDS` with a placeholder name in `redact.ts` and a label in `src/popup/components/redaction-panel.ts`. Add what it should find to `tests/unit/detect.test.ts`, and similar harmless text to its "leaves ordinary ticket text alone" test. Avoid nested repetition in patterns, since they run on every change to the page. `npm run bench` times redaction and activity merging on large made-up records, and `node scripts/bench.mjs <folder>` does the same for another copy of the project, to compare.

## Fix or add a field type

Each adapter's `values.ts` holds an ordered list of readers. Each returns the displayed value, `""` for an empty field, or `null` to pass to the next reader.

1. Copy the field's HTML from the page (right-click the field, then Inspect) and remove any real data.
2. Add it to `tests/fixtures/pages.ts` with the value you expect in `tests/e2e/extraction.spec.ts`, or to their `workspace` counterparts.
3. Write a reader and add it to `READERS`, above any more general reader that would claim the field first.

## Add or fix a chat

`src/shared/chats.ts` lists the chats: where each opens and which addresses it may redirect to. `src/background/editors.ts` says where each keeps its chat box. Add the same addresses to `host_permissions` in the manifest, a logo named after the `id` to `src/popup/logos`, and the `id` to `aiProviders` in `src/managed-schema.json`, so that organisations can choose it. If a site changes and pasting stops working, look at its selectors in `editors.ts` first. Without a match nothing is pasted, since any other box could be a feedback form or a draft. List the addresses of existing conversations there too, so that a record never ends up in one.

What an organisation requires is decided in one place, `obstacles` in `src/shared/policy/ai-policy.ts`. The popup uses it to explain what is missing, and the background script asks it again before it opens a chat and right before it pastes, so a new rule needs to go there and nowhere else. Copying has its own rule in `src/shared/policy/copy-policy.ts`, so anything new that puts a record on the clipboard must ask `isCopyable` first. A mistake in a policy must make it stricter, never looser.

The popup closes when a tab opens, so the background script does the pasting. `requests.ts` there follows each request from being accepted to its end, including the wait if Chrome has to ask for access, and `deliver.ts` opens the tab and waits for the chat box. `paste.ts` must never press a key, click or submit. It sends a paste event rather than typing, because an editor can take a typed line break for Enter.

## Identifying fields

Privacy mode leaves out the field that matches `displayValue`, and those named like `number`. If your interface knows of others for a table, list their names in `identifiers`.

## Add an interface

1. Create a folder in `src/content/adapters/` that exports an `ExtractionAdapter`:

   ```ts
   import type { ExtractionAdapter } from "../adapter.ts";

   export const portalAdapter: ExtractionAdapter = {
     id: "portal",
     extract(doc) {
       // Return null quickly when this is not your interface: this runs on every page change.
       return null;
     },
   };
   ```

2. Add it to `adapters` in `registry.ts`.
3. Add mock pages and tests.

If the interface loads parts of a record on demand, mark missing fields `unread`, count missing entries in `activity.unread`, and implement `loadRest`, which returns `end` only if it saw all of the activity. The popup then offers **Load the rest**.

### Rules for adapters

- Only read. Do not click, focus or fetch, and do not keep record data between calls. Scroll only in `loadRest`, and restore the position afterwards. The one click, on the Details tab, is made by `openForm` in `src/content/index.ts` when the user asks.
- Use stable names for `field.name`, because saved choices depend on them. Use the platform's column names where the page has them, so choices carry over between interfaces.
- Return displayed values, never a bare sys_id.
- Return entries oldest first. `resolveChronology` in `src/shared/activity/chronology.ts` handles the date formats.
- Mark an entry `comment` only when you are sure customers can see it. Otherwise use `other`, which keeps ServiceNow's label.
- Put anything that makes the export less trustworthy in `warnings`.

## How workspaces differ

The component names come from public code that reads live workspaces, and are listed at the top of `workspace/record.ts`. A ServiceNow upgrade can change them, so look there first if workspaces stop working.

`findRecord` starts from the fields and works outwards to the form, because the wrappers vary between versions. If it had to guess at the form, the snapshot carries a warning. When it finds nothing, the popup offers **Copy page structure** (`src/content/structure.ts`), which shows how the page is built without its content.

- **Shadow roots.** Selectors on the document do not reach inside web components. Use `deepElements`, `composedParent` and `readText` from `dom.ts`, which do. For an element's own shadow root use `shadowOf`, which also reads closed ones.
- **One walk per look.** These pages can hold over 10,000 elements. For the whole page use `allElements`, which walks it once for everything inside `inOneScan`. Wrap costly lookups in `oncePerScan`.
- **Several records in one page.** Records in other workspace tabs stay in the page, hidden. Always start from `findRecord`, which picks the one on screen.
- **On-demand rendering.** An empty shell means "not loaded", not "empty". A field can be dropped again when it leaves the screen, so `merge.ts` keeps its value until the popup closes. Records are told apart by `url`, or by `draftKey` if unsaved. It does the same for activity entries, which have no ID, so they are matched by author, type, date and text, or by ID if the tile has one. Entries are only kept when scrolling can explain why they are missing, since one that was edited or removed must not come back.
- **Codes and labels.** A dropdown's `value` attribute is the stored code. Read the text shown on it.

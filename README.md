# Record to Markdown for ServiceNow

A Chrome extension that copies the ServiceNow record you are viewing to your clipboard as structured Markdown, ready to paste into an LLM your organisation has approved.

It works on any table shown in the classic form, including custom ones. Fields are discovered from the page, so there is nothing to configure per table or instance.

## Install

You need Node 22.18 or later and Chrome 123 or later.

```bash
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `dist` folder.
3. Pin the extension from the puzzle-piece menu.

After rebuilding, click the reload arrow on the extension's card.

## Use

1. Open a record, then click the extension.
2. Choose the fields and activity types to include. Each table remembers its own choices.
3. Check any warnings and the preview, then click **Copy Markdown**.

The popup updates while it is open if the page is still loading. Clicking on the page closes it, so load older activity first and then reopen it.

### What gets exported

- **Fields** on every form tab, open or not. Fields hidden by a UI policy or client script, password fields and unsent comment drafts are left out. So are fields in a collapsed section when the form is not using tabs.
- **Empty fields** are left out unless you choose **Include empty fields**.
- **Activity** is listed oldest first. Every comment is marked `customer-facing` and every work note `internal`. An entry of any other type keeps ServiceNow's own label and is never assumed to be customer-facing.
- **Warnings** about the record or its activity are also written into the Markdown, so the LLM knows about the gaps.

### Incomplete activity

You are warned when:

- the stream is still loading, or offers a control to load more
- ServiceNow states a higher entry count than the page contains
- 250 entries are loaded, which is ServiceNow's default display limit
- the page's activity filter is hiding entries
- an email's body has not been expanded
- the oldest entry is over a day newer than the record's Created date, if the form shows it
- the form has no activity stream

These are signs, not proof. ServiceNow does not always reveal that entries are missing, so no warning does not guarantee a complete history. The checks for a load control and an entry count recognise English text only.

## Privacy and permissions

Everything happens in your browser. The extension makes no network requests and never clicks, edits or submits anything on the page. It reads only what ServiceNow has already sent to your browser.

| Permission | Why |
| --- | --- |
| `activeTab` | Read the current tab, only after you click the extension |
| `scripting` | Run the reader in that tab and its frames |
| `storage` | Remember choices per table: table names, field names and on/off settings, never record values |

It asks for no access to specific sites, so it works on any instance address. As a result it cannot read a record embedded in a page from a different domain. Open the record directly instead.

Copied text can contain personal data and internal work notes. Check the preview before pasting it anywhere.

## Development

| Command | Does |
| --- | --- |
| `npm run watch` | Rebuilds TypeScript on change. Restart it after editing HTML, CSS or the manifest |
| `npm run test:unit` | Tests formatting, ordering and preferences |
| `npm run test:e2e` | Tests extraction and the built extension in Chromium. Run `npx playwright install chromium` once first |
| `npm test` | Type check and all tests |

The browser tests use mock pages in `tests/fixtures/pages.ts`, not a live instance.

To support another interface or fix a field that reads wrongly, see [docs/extending.md](docs/extending.md).

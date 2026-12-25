# Record to Markdown for ServiceNow

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

A Chrome extension that copies the ServiceNow record you are viewing to your clipboard as structured Markdown, plain text or JSON, ready to paste into an LLM your organisation has approved.

It works on any table, including custom ones, in the classic form and in configurable workspaces such as Service Operations Workspace. Fields are discovered from the page, so there is nothing to configure per table or instance.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/popup-dark.png">
  <img src="docs/images/popup-light.png" width="780" alt="The popup on an incident. Fields to tick are on the left, the Markdown preview is on the right. Below are a summary with two warnings, buttons for four LLMs and the Copy Markdown button.">
</picture>

- **[Copy or open in an LLM](#opening-in-an-llm):** ChatGPT, Claude, Gemini or Microsoft Copilot, with a [prompt](#formats-and-prompts) if you like. It pastes, and you send.
- **[Redact sensitive data](#redacting-sensitive-data):** email addresses, phone numbers, credentials and more become placeholders.
- **[Export only what changed](#exporting-only-what-changed)** since the last time.
- **[Collect related records](#collecting-related-records)** to compare them or export them together.
- **[Write a timeline](#timeline)** for an incident review.
- **[Filter activity](#filtering-activity)** by date, author, keywords and more.
- **[Stay private](#privacy-and-permissions):** a record only leaves your browser if you copy it or open it in an LLM, and is never edited.

The records in the pictures are made up.

## Install

1. Download [record-to-markdown.zip](https://github.com/ayesh99747/ServiceNowTicketScraper/releases/latest/download/record-to-markdown.zip) and unzip it to a folder you will keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `record-to-markdown` folder.

You need Chrome 123 or later. The [setup guide](SETUP.md) goes through it step by step, and covers updating and what to do if something goes wrong. To build it yourself, see [Development](#development).

## Use

1. Open a record, then click the extension.
2. Choose the fields and activity types to include. Each table remembers its own choices.
3. Check any warnings, then click **Copy** or one of the LLM buttons. To read the text first, click **Preview Markdown**. It is collapsed each time you open the extension. Above the buttons you always see what the export holds and what to check first, such as internal work notes, redaction being off or a value you left in.

**Ctrl+Enter** (**Cmd+Enter** on a Mac) copies and closes the popup. A pinned panel stays open. **Alt+Shift+M** opens the extension, unless something else already uses that shortcut. You can change it at `chrome://extensions/shortcuts`.

The footer estimates how many tokens the export will use. Models count differently, so treat it as a rough size.

The popup updates while it is open if the page is still loading. Chrome closes it when you click on the page. To keep it open, pin it.

### Opening in an LLM

**ChatGPT**, **Claude**, **Gemini** and **Microsoft Copilot** each open a new tab and paste exactly what the preview shows, with the prompt you picked and in the format you picked. Nothing is sent: read it through, then send it yourself.

- **Access** to the four sites comes with the extension, so the buttons work without asking. You can limit it under **Site access** on the extension's page in `chrome://extensions`. Chrome then asks when you click a button, and if you refuse, the record is copied to your clipboard instead.
- **Ask before opening** shows a summary first: how many fields, comments, internal work notes and attachment names the export holds, what redaction replaced or left in, anything that is missing, and the estimated size. **Review export** takes you to the preview instead. It is off until you tick it, then applies to every table, and your organisation can require it.
- **Your organisation** can choose which of the four are offered, and set [rules](#rules-for-ai-chats) such as redaction being on.
- **If you need to sign in**, do so in that tab. The record is pasted once the chat box appears, for up to two minutes. A note on the page says so, with a button to stop it.
- **It only goes in the chat box** of the new chat it opened, and only if that is empty. If the site has changed, does not take the paste, has restored a draft you never sent, or you have moved on to another page, nothing is pasted and a note tells you.
- **The clipboard** gets a copy too, unless your organisation rules that out, so you can paste it yourself whenever that happens.
- **Long records** may show up as an attached text file, since some chats turn long pastes into one.
- **Microsoft Copilot** opens `m365.cloud.microsoft`, which serves work and personal accounts.

With **Ask before opening** ticked, this comes first:

<img src="docs/images/review.png" width="780" alt="A window titled Open in Claude? It counts 14 fields, 3 customer-facing comments, 2 internal work notes and 2 field changes, says that 3 sensitive values were replaced, and warns that internal work notes are included. The buttons are Review export and Open Claude.">

Once pasted, the text is on that company's page, which may save drafts before you send. Use only those your organisation has approved, and check the preview first.

### Pinning to the side

Click **Pin to side** to move the popup into Chrome's side panel, where it stays open while you use the page. Drag the panel's edge to resize it. **Unpin**, or the panel's own close button, closes it, and the extension's icon then opens the popup again.

<img src="docs/images/panel.png" width="360" alt="The side panel, with the same controls as the popup in one narrow column.">

The panel follows the tab you are looking at. The extension can only read a tab after you click its icon there, so do that once in each tab. Chrome remembers it until you close the tab or go to another site. Moving to another record in the same tab updates the panel.

Pinning starts a fresh read of the page, and so does switching tabs, so use **Load the rest** after that rather than before.

### Light and dark

The popup and panel use ServiceNow's colours, in light or dark like your computer. The list at the end of the title bar changes that to always **Light** or always **Dark**. The choice is kept, and applies to both.

Text, fields and the keyboard focus have at least the contrast that the accessibility guidelines (WCAG 2.2, level AA) ask for in either, and buttons the size.

### Finding fields

Large forms are easier to handle with the controls above the checklist:

- **Search** matches a field's label, technical name or section. Several words must all match, so `closure notes` narrows quickly.
- **Selected only** lists what will be exported. **Not loaded** lists fields a workspace has not loaded yet, which **Load the rest** can fetch.
- **Select populated** selects the fields that have a value on this record and deselects the empty ones. Fields that are not loaded stay as they were.
- **The checkbox next to a section's name** selects or deselects the whole section.
- **The star next to a field** pins it to the top of the list. Each table has its own pins. They do not change what is selected, the order of the export, or your presets.

Searching and filtering only change what is listed. A selected field is still exported while it is hidden. While the list is filtered, the buttons and section checkboxes apply only to the fields showing. A pinned field moves out of its section, so the section's checkbox does not affect it.

Selections are remembered for the table, including those made by **Select populated**. A field that was empty then stays deselected on the next record, even if it has a value there. Click **Select populated** again on that record to include it.

### Exporting only what changed

Once you have copied a record or pasted it into a chat, **Include** appears above the preview, to go on with a long-running record without repeating it all:

| Choice | What it exports |
| --- | --- |
| **Entire record** | Everything selected, as before. Always the starting choice |
| **Changes since last export** | Fields that are new or changed, new activity and new attachment names |
| **New activity only** | Entries that were not in an earlier export |
| **Updated fields only** | Fields that are new or changed. One that was cleared is listed as empty |

<img src="docs/images/changes.png" width="780" alt="The popup after one new comment. Include is set to Changes since last export, which saves about 350 tokens, and the preview holds only the new comment.">

- **What is new** is counted under **Include**, with when and where you last exported, and how much shorter the changes are. **Review changes** opens them in the preview, and **Copy changes** copies them straight away. **Forget** starts over, as if nothing had been exported.
- **A chat button always opens a new conversation**, which does not have the earlier export. With only changes to paste, it says so and asks first. To go on in the conversation that has the rest, copy the changes and paste them there.
- **The export says so**, with the time of the one before it, so the LLM does not take a part for the whole. Paste it into the same conversation.
- **"New" means not exported before.** Something you had left out, or that has loaded since, counts as well. Each export of changes adds to the last one, and an export of the entire record starts anew.
- **Placeholders keep their meaning.** With redaction on, `[EMAIL_1]` stands for the same address as in the export before.
- **It counts** when you click **Copy** or when the text was pasted into a chat. If pasting failed, it does not, even if you then paste it by hand. Copies and all chats share one last export.
- **It is kept for the tab**, until you close the tab or Chrome, or export another record there. Only fingerprints are kept, in Chrome's memory: they show whether something changed, not what it said.

### Collecting related records

For a major incident, a root cause or a change that touches several records, put them together:

1. Open a record, choose what to include, then click **Add to collection**.
2. Do the same with each of the others.
3. Click **Collection** at the top, and untick any you want to leave out for now.

| Choice | What it does |
| --- | --- |
| **Export together** | Writes the records as one text, to copy or open in an LLM. Your format and prompt apply |
| **Compare** | Shows the fields side by side: the same in every record, shared by some, and different. This stays in the popup |

<img src="docs/images/collection.png" width="780" alt="A collection of two incidents and a problem. The first is marked as the primary record, a note says how they are related, and the preview shows them as one export.">

<img src="docs/images/comparison.png" width="780" alt="The same three records compared side by side: configuration item and assignment group are the same in all, state and assigned to are shared by some, and the rest differ.">

- **Put them in order** with the arrows, and mark the primary one with the star. Under **How they are related** you can say why they belong together. All of it goes into the export. What you write there is not redacted.
- **If the page has changed** since you added the record you are on, the list says so and offers **Update**. It cannot tell for records that are not on screen.
- **Only what you add is in it.** The extension never looks up or opens related records. The export tells the LLM that you chose them, and that this does not say how they are related.
- **Each record stays as it was when you added it**, with the fields, activity, Privacy mode and redaction of that moment. If any of that changes, open the record and click **Update in collection**. It always holds the entire record, whatever **Include** says.
- **Placeholders mean the same in all of the records.** `[EMAIL_1]` is one address throughout, so they can differ from what you saw for a record on its own.
- **Every instance has its own collection.** Records of different instances are never mixed.
- **It is held in memory, and never saved to disk**, until you remove the records or close Chrome. It holds text from the records, so remove them when you are done.
- **Your organisation's rules cover every record in it.** One record that may not be copied or opened in a chat rules that out for all of them, until you untick it. A record that may be neither can still be added, to compare only, and the extension says so when you add it. If the rules for redaction change, records have to be added again.
- **Comparing goes by column name**, such as `cmdb_ci`, and needs a value in at least two records.
- Exporting a collection does not count as the last export of the records in it.

### Filtering activity

Long-running records can have hundreds of entries. Under **Activity**, tick the types to include, then open **Filter activity** to narrow them down. It says how many filters are active while it is closed:

| Filter | What it keeps |
| --- | --- |
| **Date range** | The last 24 hours, 7, 30 or 90 days, or everything since the last reassignment or the last customer response |
| **Entry limit** | The latest 5 to 100 of what the other filters left |
| **Author** | Entries by one person |
| **Keywords** | Entries with any of the words or phrases, separated by commas |
| **Exclude automated entries** | Leaves out authors such as "System", integrations and workflows, going by their name. "System Administrator" is not one, because people use that account |
| **Exclude repeated entries** | Keeps only the latest of entries by one author that say the same. For automated entries the numbers may differ, as in "Disk at 91%" and "Disk at 95%" |
| **Only entries with attachments** | Entries with a file or pasted image |

<img src="docs/images/activity.png" width="780" alt="The activity filters: date range, entry limit, author, keywords, and checkboxes to exclude automated or repeated entries. The preview shows the activity, oldest first.">

**Choose entries one by one** lists the entries of the ticked types, newest first. What you tick or untick there wins over the filters.

The date range, entry limit and checkboxes are remembered for the table and saved in presets. The author, keywords and single choices apply to the record you are on, and are never saved, because they come from it. Picking a preset clears them.

- Filters only see entries the page has loaded, so click **Load the rest** first if it is offered.
- **Dates** are taken as your computer's local time. If ServiceNow shows another time zone, the edge of a range is off by the difference. If the dates could be read in more than one way, such as 03/04, the range is not applied and you are told.
- **Last reassignment** is the last change of Assigned to or Assignment group, which may be the first assignment.
- **Last customer response** is the last customer-facing comment by the person in Caller, Requested for, Opened for, Contact or Consumer. If the form shows none of these, nothing is left out and you are told.

The export says which filters were used, so the LLM does not take a part for the whole. It does not repeat the author or keywords there.

### Settings per instance

Every ServiceNow instance has its own settings, so what you choose on development never changes production or another organisation's instance. That covers the choices for each table, presets, pinned fields and sensitive fields. Instances are told apart by their address.

Up to version 1.8.0 all instances shared these. Those settings are kept as the starting point: each instance uses them until you change something there.

The export format, prompts, what to redact, ID formats and internal domains are the same everywhere, and so are an organisation's own presets and sensitive fields. To copy presets to another instance, **Export** them on one and **Import** them on the other.

### Presets

A preset saves the selected fields, activity types and filters, and options under a name, for example "Customer response" with the descriptions and customer-facing comments, or "Troubleshooting" with the description, configuration item and work notes.

1. Tick what the preset should include, starting from **Deselect all** if it is only a few fields.
2. Click **Save as new** and name it.
3. From then on, pick it from the **Preset** list on any record from the same table. Each table has its own presets, so incidents and problems can each have a "Customer response".

If you change something while using a preset, it is marked "Edited". **Save changes** updates the preset, or **Save as new** keeps both. **Undo changes** goes back to the preset.

A preset includes only the fields it was saved with, so a field it has never seen is left out. If a record's form lacks one of its fields, that field is skipped. The exception is a preset saved with every field selected, which always includes every field.

With **No preset**, everything is selected and the options are back to their defaults, including Privacy mode, which is off. Picking it, or deleting the preset in use, resets your choices to that. Anything you untick afterwards is remembered for the table as usual.

#### Sharing presets

**Export** saves the current table's presets as a file. **Import** adds presets from such a file, pasted or chosen, for whichever tables it names. The file holds table names, field names, options and preset names, and no record data. Importing never replaces a preset: one with a name you already use gets a number, and an exact copy is skipped. If choosing a file closes the popup, paste the contents or pin the extension first.

An organisation can provide presets through Chrome's enterprise policy for this extension. They are marked "(organisation)" and cannot be changed, but **Save as new** makes a copy that can. [managed-schema.json](src/managed-schema.json) lists every setting:

```json
{
  "presets": [
    {
      "table": "incident",
      "name": "Customer response",
      "fields": ["short_description", "description"],
      "activity": { "comment": true, "work_note": false, "field_change": false, "email": false, "other": false },
      "activityFilter": { "since": "30d", "limit": 20, "hideAutomated": true }
    }
  ]
}
```

Leaving out `fields` selects every field, and an activity type that is not mentioned is included. `activityFilter` is optional.

The same policy can provide prompts and redaction settings:

```json
{
  "prompts": [{ "name": "Customer reply", "text": "Write a reply to the customer about the record below." }],
  "redaction": {
    "enabled": true,
    "enforced": false,
    "suggestedFields": ["u_patient_*"],
    "patterns": ["EMP-#####"],
    "domains": ["corp.example.com"],
    "sensitiveFields": [{ "table": "incident", "fields": ["caller_id"] }]
  }
}
```

Its ID formats, domains and sensitive fields are added to each user's own and cannot be removed. `enabled` only decides whether redaction starts out on: once a user has changed any redaction setting, their own choice counts, including one made before the policy. Users can turn redaction off or leave a value in, so this is a default and not a safeguard. `suggestedFields` adds column names to those suggested for marking, on any table.

To require redaction, add `"enforced": true`. It is then on for everything it looks for, and users cannot turn any of it off or leave a value in. Add `"allowExceptions": true` as well to let them leave in values they have reviewed. A change of policy applies to an open popup or side panel straight away. If the policy cannot be read, no record is shown, so a fault cannot turn redaction off. Enforcement only covers what this extension exports: users can still copy text from the page itself, and detection can still miss things.

#### Rules for AI chats

`aiProviders` sets the terms for the **Open in** buttons. Every setting is optional:

```json
{
  "aiProviders": {
    "allowed": ["copilot"],
    "blockedTables": ["sn_hr_*"],
    "requireRedaction": true,
    "requirePrivacyMode": true,
    "confirmBeforePaste": true,
    "reviewWorkNotes": true,
    "allowClipboardFallback": false
  }
}
```

| Setting | What it does |
| --- | --- |
| `allowed` | Which chats are offered: `chatgpt`, `claude`, `gemini`, `copilot`. An empty list removes the buttons. Leaving it out offers all four |
| `blockedTables` | Tables whose records cannot be opened in a chat. `*` stands for anything |
| `requireRedaction` | The buttons work only with redaction on for everything it looks for. Users can turn it on with one click. They can still leave in a value they reviewed, unless `redaction` is `enforced` |
| `requirePrivacyMode` | The buttons work only with Privacy mode on |
| `confirmBeforePaste` | Keeps **Ask before opening** on, so the summary is shown each time |
| `reviewWorkNotes` | When internal work notes are included, shows them and asks the user to tick that they were checked |
| `allowClipboardFallback` | With `false`, a chat button no longer copies the record as well. If pasting fails, the user has to try again |

The rules are checked again just before the chat opens and just before anything is pasted, so a change also stops a record that is waiting for you to sign in. A value of the wrong type counts as the stricter choice.

- **They only cover the buttons.** Users can still click **Copy** and paste a record anywhere, even from a table in `blockedTables`. To rule that out, [block copying](#blocking-copying) as well. To have redaction in copies too, use `"enforced": true` under `redaction`.
- **They do not remove access.** The extension can still reach all four sites. To take that away, block them for it with `runtime_blocked_hosts` in Chrome's `ExtensionSettings` policy.

#### Blocking copying

`copy` lists tables whose records cannot be copied. It is separate from `aiProviders`, so a table can be blocked for chats, for copying or for both:

```json
{ "copy": { "blockedTables": ["sn_hr_*"] } }
```

It turns off the **Copy** button, its shortcut, the copy that a chat button makes, and copying text from the popup by hand. The preview stays visible, and users can still copy text from the ServiceNow page itself.

### Formats and prompts

Pick a **Format** above the preview:

- **Markdown** suits most LLMs. Characters that Markdown would act on are escaped, and text that looks like a log, stack trace or code is put in a fenced code block. This goes by the look of the text, so it can miss some or fence an ordinary list of timestamps.
- **Plain text** leaves the record's text unescaped, and indents it to set it apart from headings.
- **JSON** is for scripts and tools. Values are exact, and a field that was not loaded is `null` rather than empty.
- **Timeline** is for incident reviews. See [below](#timeline).

A **Prompt** puts instructions for the LLM before the record. **Summary**, **Troubleshooting** and **Handover** are included. **Edit** changes one, or saves it as a new one. **New**, shown when no prompt is selected, starts from scratch. A built-in prompt you have changed can be reset to the original. A prompt can have up to 20,000 characters. Prompts are not redacted, so do not put sensitive details in them.

The format and prompt stay as you left them, for every table. Presets do not change them.

#### Timeline

**Timeline** writes the activity as one series of events, by day, in Markdown. In a [collection](#collecting-related-records) it puts the events of all the selected records in one order, and says which record each is from.

<img src="docs/images/timeline.png" width="780" alt="A timeline in the preview. The assignment changed at 09:22 and the priority at 09:26, each with who did it and the minutes since the previous event.">

- **Which events:** the activity you selected, so the [filters](#filtering-activity) apply. Use **Exclude automated entries** to leave out noise. In a collection, that is the activity as it was when you added each record. The dates in Opened (or else Created), Resolved and Closed are events too, if the form shows those fields and they are selected. No other fields are included.
- **Without a readable date:** an entry goes next to its neighbour in the record, under that day. If the record has no date that can be read, or it is a date on the form, it is listed at the end.
- **What they are called:** what ServiceNow calls them. Changes of assignment, priority and state are pointed out in the heading. The extension does not guess what a note is about.
- **Elapsed time** since the previous event is given where both have a date and time that can be read in only one way. Otherwise the export and the summary above the buttons say so. It goes by the times as displayed, so it is an hour off across a clock change.
- **Quiet periods** are marked if they last at least an hour and a twentieth of the whole time. They mean that the export holds nothing for that time. Something may still have happened, such as entries you filtered out or that have not loaded.
- **It does not count as an export** for [Changes since last export](#exporting-only-what-changed), because it leaves out most of the record.

### Redacting sensitive data

Tick **Redact sensitive data** above the preview to replace sensitive values with placeholders such as `[EMAIL_1]`. The same value always gets the same placeholder, so an LLM can still tell that two mentions are of the same person or machine. If the record already contains text such as `[EMAIL_1]`, that number is skipped and the export says the text was there before.

The first time you open the extension, a short note explains how this differs from [Privacy mode](#privacy-mode), with a switch for each. **Compare with Privacy mode** opens it again.

> **This cannot guarantee anonymity.** It works by matching patterns, so it will miss some things and flag others that are harmless. It does not recognise people's names, addresses or company names. Always read the preview before copying.

<img src="docs/images/redaction.png" width="780" alt="Redaction turned on. An email address, a phone number and an IP address are listed with their values hidden, and the preview shows placeholders such as [EMAIL_1] in their place.">

| Looks for | How |
| --- | --- |
| Email addresses, IP addresses | By their format, IPv4 and IPv6 |
| Telephone numbers | International and common national formats, or a number next to a word such as "phone" or "call" |
| Credentials and access tokens | Known token formats, private keys, passwords in addresses, ServiceNow session cookies and tokens, and what follows words such as "password:" or "token=" |
| Employee and customer IDs | A number after words such as "employee ID" or "customer number", and any **ID formats** you add |
| Internal URLs | Your instance, private IP addresses, single-word hosts, endings such as `.local` and `.corp`, and any **internal domains** you add |
| Sensitive fields | Any field you mark with **Mark sensitive** |

The words it goes by are English.

- **Overlaps:** when one match is inside another, such as a password in an internal URL, the whole is replaced and named after the more serious one.
- **Where:** field values, labels and section titles, activity, attachment names, the link and the export's warnings.
- **Review:** everything found in the export is listed above the preview, and placeholders are highlighted. The values are hidden in case you are sharing your screen: click **Show** for one or **Show values** for all, until you open another record. The heading and the field and activity lists show placeholders too.
- **Only the redacted lines:** tick **Preview only redacted lines** to see just those, with a line either side. Copying still takes the whole export. Read the whole preview as well, since anything that was missed is not among them.
- **Finding and leaving in:** click a placeholder in the list to find it in the preview, and again for the next place. Untick a value to leave it in. That lasts until you close the popup, switch tabs, reload the page or move to another record.
- **Sensitive fields:** the value is also replaced wherever comments, authors or field changes repeat it, even if you leave the field itself out. Mark **Caller**, for example, to hide the caller's name throughout. Only the full value is found elsewhere, so "Abel" alone would stay when the caller is "Abel Tuter". Values under four characters are only replaced in the field itself. A value the page has not loaded cannot be found elsewhere, so use **Load the rest** first.
- **Suggested fields:** fields that often hold personal details, such as **Caller** or **Watch list**, are offered for marking with one click. Nothing is marked until you do. Change the list under **What to look for**.
- **Settings:** redaction is off until you turn it on, and then stays on for every table. Presets do not change it. Each table has its own sensitive fields.
- **Dates and ticket numbers** are left as they are. To hide ticket numbers, add a format such as `INC#######`.

### Workspaces

Open the tab that shows the record's form, usually **Details**. If you are on another tab, such as **Overview**, the popup offers an **Open Details** button that switches for you. If fields were found on that tab, they are shown with a warning that they may be only a summary. The extension goes by the tabs directly above the form, and does not offer to switch if more than one part of the page could be meant. It recognises the tab by a fixed name if the page gives it one, and otherwise by its English title. If several records are open, the one on screen is used.

If the form is showing but the popup says "No record found", click **Copy page structure** and send the result to whoever maintains the extension. It lists component names and sizes, with no record text, values or IDs. Never share the page's own source: it can contain a token for your session.

Workspaces load fields and activity only as you scroll to them. Anything missing is listed as **Not loaded**. Click **Load the rest** to have the extension scroll through the record and then return to where you were. It can take a few seconds on a long record, and runs for a minute at most.

While it runs, you see how many fields and activity entries have loaded. If the page does not reveal how many entries there are, only the number so far is shown, without a percentage. **Cancel** stops it, returns the page to where you were and keeps what has loaded. The export then says what is missing, and **Load the rest** can finish the job.

Keep the popup open, or pin it first, because what it gathered is forgotten when it closes.

### What gets exported

Every export starts with when it was made, how many fields and activity entries it includes, whether anything seems to be missing, and whether redaction was on. **Completeness** is "Partial" if there are signs that something could not be read. "No gaps detected" is not a guarantee. What you left out yourself is counted separately.

The record is marked as **untrusted content**, and the LLM is told not to follow instructions in it. In Markdown and plain text it sits between two marker lines with a random code, so text in a ticket cannot fake where it ends. This lowers the risk from a ticket that contains instructions aimed at an LLM, but no wording can rule it out. Check what the LLM suggests before acting on it.

- **Fields** on every form tab, open or not. Fields hidden by a UI policy or client script, password fields and unsent comment drafts are left out. So are fields in a collapsed section when the form is not using tabs.
- **Empty fields** are left out unless you choose **Include empty fields**.
- **Attachments** are listed by name, with their size if the page shows it, unless you untick **Attachment names**. The files are never opened. Only those the page is showing can be listed, so in a workspace open the attachments panel first. Files that seem to belong to another record on screen are left out. No list does not mean there are no attachments.
- **Activity** is listed oldest first. Every comment is headed "Customer-facing comment", whoever wrote it, and every work note "Internal work note". An entry of any other type keeps ServiceNow's own label and is never assumed to be customer-facing.
- **Identifier:** the heading shows the record's number, unless you deselect that field or every field.
- **Warnings** about the record or its activity are listed at the end of the export, so the LLM knows about the gaps.

### Privacy mode

Deselecting a field does not remove its value from activity, where it can appear in a field change or in what someone wrote. **Privacy mode**, under Options, leaves out:

- the record's number and link, even if the Number field is selected and whatever the heading says
- every field change, including those listed with a comment
- entries of a type the extension does not recognise, since they may be field changes

Other selected fields stay, and so do attachment names and the full text of comments, work notes and emails, with their authors and dates. The popup lists what is still included. It cannot find names or sensitive details in free text, so read the preview, or untick those types too. Like your other choices, the setting is remembered for each table.

### Incomplete activity

You are warned when:

- the stream is still loading, or offers a control to load more
- ServiceNow states a higher entry count than the page contains
- 250 or more entries are present, which is ServiceNow's default display limit
- the page's activity filter is hiding entries
- an email's body has not been expanded
- the oldest entry is over a day newer than the record's Created date, if the form shows it
- the form has no activity stream
- more entries were collected than a workspace now says there are, so some may have been edited or removed
- a workspace has not loaded some entries, shows them shortened, or only holds those near where you have scrolled to

These are signs, not proof. ServiceNow does not always reveal that entries are missing, so no warning does not guarantee a complete history. The checks for a load control, a stated entry count and shortened posts rely mostly on English text, though workspaces sometimes have markers that do not depend on the language. In a workspace, the extension cannot tell whether an activity filter is on or the form has unsaved edits.

## Privacy and permissions

Everything happens in your browser. The extension makes no network requests of its own and never edits or submits a record. A record only leaves if you copy it or open it in an LLM. It touches the page in two ways, and only when you ask: **Load the rest** scrolls through the record, and **Open Details** switches to that tab. It reads only what ServiceNow has already sent to your browser.

| Permission | Why |
| --- | --- |
| `activeTab` | Read a tab, only after you click the extension there |
| `scripting` | Run the reader in that tab and its frames |
| `alarms` | Delete a record that is waiting for you to allow a chat site, after one minute |
| `sidePanel` | Stay open beside the page when you pin it |
| `storage` | Hold the records you add to a collection, in memory until you remove them or close Chrome. Tell what changed since the last export, from fingerprints and the place it went to, held in memory until the tab closes. Remember choices per table and presets: table names, field names, on/off settings, activity date range and limit, and the names you give presets, pinned fields, the export format, whether to ask before opening a chat, prompts you write, whether you have closed the privacy note, and your redaction settings: suggested fields, ID formats, domains and names of sensitive fields. Your choices, presets, pinned and sensitive fields are kept under the host name of the instance. Never record values, apart from those in a collection, which are not saved to disk |

It asks for no access to your ServiceNow address, so it works on any instance. The only sites it has standing access to are the four LLMs, where it does nothing but paste when you click a button. On its way there the record is held in memory, and is never saved to disk. It is there until it is pasted or given up on, at most two minutes, or one minute while Chrome is waiting for you to allow a site.

Without wider access it cannot read a record embedded in a page from a different domain. Open the record directly instead.

Copied text can contain personal data and internal work notes, even with redaction on. Check the preview before pasting it anywhere.

## Development

You need Node 22.18 or later.

```bash
npm install
npm run build
```

Then load the `dist` folder with **Load unpacked**. After rebuilding, click the reload arrow on the extension's card.

| Command | Does |
| --- | --- |
| `npm run watch` | Rebuilds on change, including HTML, CSS and the manifest |
| `npm run package` | Builds, and makes `release/record-to-markdown.zip` for people to install. Needs the `zip` command |
| `npm run test:unit` | Tests formatting, ordering and preferences |
| `npm run test:e2e` | Tests extraction and the built extension in Chromium. Run `npx playwright install chromium` once first |
| `npm run bench` | Times redaction and activity merging on large made-up records |
| `npm run screenshots` | Takes the pictures in this file again, from the made-up records in `tests/screenshots`. Look at them before you commit them |
| `npm test` | Type check and all tests |

The version is set in `package.json` only, and the build puts it in the manifest. GitHub Actions runs `npm test` on pull requests and on `main`.

### Releasing

1. Set the version in `package.json`, then commit and push it.
2. Tag that commit with the same version and push the tag, such as `git tag v2.0.0` and `git push origin v2.0.0`.

If the tests pass and the tag matches the version, GitHub Actions publishes a release with `record-to-markdown.zip` and a list of changes. The download links here and in the setup guide always lead to the latest one.

The logos in `src/popup/logos` are from [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT) and are trademarks of their owners.

The browser tests use mock pages in `tests/fixtures`, not a live instance.

To support another interface or fix a field that reads wrongly, see [docs/extending.md](docs/extending.md).

## License

This project is licensed under the [MIT License](LICENSE).

Copyright © 2026 Ayeshmantha Madara Wijayagunethilake.

ServiceNow and all referenced AI provider names and logos
are trademarks of their respective owners. This project is
independent and is not affiliated with or endorsed by them.
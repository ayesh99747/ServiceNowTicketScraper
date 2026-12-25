# Setting up Record to Markdown for ServiceNow

It takes about two minutes. You need Chrome 123 or later on a computer. To see which you have, open `chrome://version`.

The extension is not in the Chrome Web Store, so you download it as a zip and point Chrome to the unzipped folder.

## Install

1. **Download** [record-to-markdown.zip](https://github.com/ayesh99747/ServiceNowTicketScraper/releases/latest/download/record-to-markdown.zip). To choose another version, see [all releases](https://github.com/ayesh99747/ServiceNowTicketScraper/releases). Take the file with that name, not "Source code", which does not work in Chrome.
2. **Unzip it.** On Windows, right-click it and choose **Extract All**. On a Mac, double-click it.
3. **Move the `record-to-markdown` folder** to where it can stay, such as your Documents. Chrome runs the extension from there, so it stops working if you move or delete the folder.
4. **Open** `chrome://extensions` by typing it in the address bar.
5. **Turn on Developer mode** at the top right, and leave it on.
6. **Click Load unpacked** and choose the `record-to-markdown` folder, the one that has `manifest.json` directly in it.

It then appears in the list:

<img src="docs/images/extensions.png" width="900" alt="Chrome's Extensions page. Developer mode is on at the top right, Load unpacked is at the top left, and Record to Markdown for ServiceNow is in the list with a round reload arrow at the bottom of its card.">

To keep its icon in view, click the puzzle piece next to the address bar, then the pin next to **Record to Markdown for ServiceNow**.

## Try it

1. Open a record in ServiceNow, such as an incident.
2. Click the extension's icon, or press **Alt+Shift+M**.
3. Click **Copy Markdown** and paste it into an empty document.

The [README](README.md#use) explains everything else. Before you share a record, read about [redaction](README.md#redacting-sensitive-data) and [what the extension can access](README.md#privacy-and-permissions).

## Update

It does not update by itself. The version you have is on its card at `chrome://extensions`. To be told about new ones, choose **Watch**, **Custom**, then **Releases** on the GitHub page.

1. Download and unzip the new version, as above.
2. Delete the old `record-to-markdown` folder and put the new one **in the same place, with the same name**.
3. Click the round reload arrow on the extension's card at `chrome://extensions`.

Do not click **Remove** in Chrome: that deletes your settings and presets. Chrome also goes by where the folder is, so from another place it counts as a new extension, without your settings. The same goes for changing from a `dist` folder you built yourself. If you have to move it, first [export your presets](README.md#sharing-presets), then import them afterwards.

## Remove

Click **Remove** on its card at `chrome://extensions`, then delete the folder. This deletes your settings too.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| The download link says "Not found" | The project may be private. Sign in to GitHub with an account that has access, or ask its owner |
| "Manifest file is missing or unreadable" | You chose the wrong folder. Unzipping can put one folder inside another: choose the one that has `manifest.json` directly in it. If there is none, you downloaded the source code instead of `record-to-markdown.zip` |
| There is no **Load unpacked** button | Turn on **Developer mode** at the top right |
| **Developer mode** cannot be turned on, or Chrome says your administrator blocks the extension | Your organisation manages this. Ask your IT department |
| The extension is off or has disappeared | Check that **Developer mode** is still on and the folder is where it was |
| There are two of them in the list | The new version was loaded from another folder. Your settings are in the older one |
| **Alt+Shift+M** does nothing | Something else may use it. Set another at `chrome://extensions/shortcuts` |
| "No record found" | Open the record itself, not a list. In a workspace, open its **Details** tab. See [Workspaces](README.md#workspaces) |

import { type Extension, expect, type Popup, test } from "./extension.ts";

test.use({ chats: "local" });

const card = (time: string, body: string) => `<li class="h-card h-card_md h-card_comments"><div class="sn-card-component_accent-bar"></div>
  <div class="sn-card-component-createdby">Abel Tuter</div><div class="sn-card-component-time"><span>Comments</span><div class="date-calendar">${time}</div></div>
  <div class="sn-widget-textblock-body">${body}</div></li>`;

async function ready(popup: Popup): Promise<Popup> {
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  await popup.evaluate("{ window.copies = []; navigator.clipboard.writeText = async (text) => void window.copies.push(text); }");
  return popup;
}
const open = async (extension: Extension) => ready(await extension.openPopup());
const preview = (popup: Popup) => popup.preview();
const choose = (popup: Popup, scope: string) => popup.evaluate(`{ const el = document.querySelector("#scope"); el.value = "${scope}"; el.dispatchEvent(new Event("change")); }`);
const isOffered = (popup: Popup) => popup.evaluate("!document.querySelector('#scope-row').hidden");
const copy = async (popup: Popup) => {
  await popup.click("#copy");
  await expect.poll(() => popup.text("#status")).toBe("Copied to clipboard");
};
const change = (extension: Extension, state: string) =>
  extension.page.evaluate((value) => {
    const el = document.querySelector<HTMLInputElement>("[id='incident.short_description']")!;
    el.value = value;
    el.setAttribute("value", value);
  }, state);

test("exports only what changed, also after the popup was closed", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  let popup = await open(extension);
  expect(await isOffered(popup)).toBe(false);
  await copy(popup);
  expect(await isOffered(popup)).toBe(true);
  const stored = await popup.evaluate<string>("Promise.all([chrome.storage.local.get(), chrome.storage.session.get()]).then(JSON.stringify)");
  expect(stored).toContain("lastExport:");
  expect(stored).not.toMatch(/INC0010001|Abel|abel@|exchange|Still failing/);
  expect(await popup.evaluate("chrome.storage.local.get().then((all) => JSON.stringify(all).includes('lastExport'))")).toBe(false);

  await choose(popup, "changes");
  expect(await popup.text("#scope-note")).toBe("Nothing new");
  await change(extension, "Printer on fire");
  popup = await open(extension);
  // Begins with the entire record each time.
  expect(await popup.evaluate("document.querySelector('#scope').value")).toBe("all");
  expect(await popup.text("#changes-last")).toMatch(/^Last export: .+, copied$/);
  expect(await popup.text("#changes-list")).toMatch(/^~ 1 field new or changed · saves ~[\d,]+ tokens$/);
  await info.attach("changes-offered", { body: await popup.screenshot(), contentType: "image/png" });
  expect(await preview(popup)).toContain("Still failing.");
  await choose(popup, "changes");
  expect(await preview(popup)).toContain("- Scope: Only what is new or changed since the export of");
  expect(await preview(popup)).toContain("Printer on fire");
  expect(await preview(popup)).not.toContain("Still failing.");
  expect(await popup.text("#field-count")).toBe("1 of 10 fields");
  await info.attach("changes", { body: await popup.screenshot(), contentType: "image/png" });
  await choose(popup, "activity");
  expect(await preview(popup)).not.toContain("Printer on fire");

  // Copying twice gives the same twice.
  await choose(popup, "changes");
  await copy(popup);
  await copy(popup);
  const [one, two] = (await popup.evaluate<string[]>("window.copies")).map((text) => text.replace(/Exported: .*/, ""));
  expect(two).toBe(one);
  popup = await open(extension);
  await choose(popup, "changes");
  expect(await popup.text("#scope-note")).toBe("Nothing new");
});

test("compares with what was pasted into a chat, and not with what never was", async ({ extension }, info) => {
  const editor = (draft: string) => `<!doctype html><div contenteditable="true" class="ProseMirror ql-editor" style="width:500px;min-height:40px">${draft}</div><script>
    document.querySelector("div").addEventListener("paste", (event) => { event.preventDefault(); event.currentTarget.append(event.clipboardData.getData("text/plain")); });</script>`;
  extension.sites["claude.ai"] = () => editor("");
  extension.sites["gemini.google.com"] = () => editor("Draft");
  await extension.page.goto(`${extension.url}/incident.do`);
  const panel = await ready(await extension.openPanel());
  const back = async () => {
    await extension.page.bringToFront();
    await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  };
  let opened = extension.context.waitForEvent("page");
  await panel.click("[data-chat=gemini]");
  await expect((await opened).locator("#record-to-markdown-note")).toContainText("already something", { timeout: 12_000 });
  await back();
  expect(await isOffered(panel)).toBe(false);

  opened = extension.context.waitForEvent("page");
  await panel.click("[data-chat=claude]");
  await expect((await opened).locator(".ProseMirror")).toContainText("Still failing.");
  await back();
  await expect.poll(() => isOffered(panel)).toBe(true);
  await choose(panel, "changes");
  expect(await panel.text("#scope-note")).toBe("Nothing new");
  expect(await panel.text("#changes-last")).toContain(", pasted into Claude");
  expect(await panel.evaluate("document.querySelector('#changes-copy').hidden")).toBe(true);
  // More arrives while it is open.
  await extension.page.evaluate((html) => document.querySelector("#sn_form_inline_stream_entries")!.insertAdjacentHTML("afterbegin", html), card("2026-03-05 09:00:00", "It is back"));
  await expect.poll(() => panel.text("#scope-note")).toBe("");
  expect(await preview(panel)).toContain("It is back");
  expect(await preview(panel)).not.toContain("Still failing.");
  expect(await panel.text("#changes-list")).toContain("+ 1 other activity entry · saves");
  await info.attach("changes-panel", { body: await panel.screenshot(), contentType: "image/png" });

  // Another record in the same tab has nothing to compare with.
  await extension.page.goto(`${extension.url}/problem.do`);
  await expect.poll(() => panel.text("#table")).toBe("Problem");
  expect(await isOffered(panel)).toBe(false);
  // Goes with the tab.
  const kept = () => panel.evaluate<number>("chrome.storage.session.get().then((all) => Object.keys(all).filter((key) => key.startsWith('lastExport:')).length)");
  expect(await kept()).toBe(1);
  await extension.page.close();
  await expect.poll(kept).toBe(0);
});

test("reviews, copies and forgets changes, and warns before they go to a new conversation", async ({ extension }, info) => {
  extension.sites["claude.ai"] = () => `<!doctype html><div contenteditable="true" class="ProseMirror" style="width:500px;min-height:40px"></div><script>
    document.querySelector("div").addEventListener("paste", (event) => { event.preventDefault(); event.currentTarget.append(event.clipboardData.getData("text/plain")); });</script>`;
  await extension.page.goto(`${extension.url}/incident.do`);
  const panel = await ready(await extension.openPanel());
  await copy(panel);
  expect(await panel.text("#scope-note")).toBe("Nothing new");
  await extension.page.evaluate((html) => document.querySelector("#sn_form_inline_stream_entries")!.insertAdjacentHTML("afterbegin", html), card("2026-03-05 09:00:00", "It is back"));
  await expect.poll(() => panel.evaluate("document.querySelector('#changes-review').hidden")).toBe(false);
  await panel.click("#changes-review");
  expect(await panel.evaluate("[document.querySelector('#scope').value, document.activeElement.id].join()")).toBe("changes,preview");
  expect(await preview(panel)).not.toContain("Still failing.");

  const isAsking = () => panel.evaluate("document.querySelector('#review').open");
  await panel.click("[data-chat=claude]");
  expect(await isAsking()).toBe(true);
  expect(await panel.text("#review-checks")).toMatch(/This opens a new conversation, which does not have the earlier export \(.+, copied\)/);
  await info.attach("changes-warning", { body: await panel.screenshot(), contentType: "image/png" });
  expect(extension.context.pages()).toHaveLength(1);
  await panel.click("#review-read-export");

  await choose(panel, "all");
  await panel.click("#changes-copy");
  await expect.poll(() => panel.text("#status")).toBe("Copied to clipboard");
  const copied = (await panel.evaluate<string[]>("window.copies")).at(-1)!;
  expect(copied).toContain("It is back");
  expect(copied).not.toContain("Still failing.");

  await panel.click("#changes-forget");
  expect(await isOffered(panel)).toBe(false);
  expect(await preview(panel)).toContain("Still failing.");
  await expect.poll(() => panel.evaluate("chrome.storage.session.get().then((all) => Object.keys(all).filter((key) => key.startsWith('lastExport:')).length)")).toBe(0);
});

test("writes a timeline, which does not count as an export of the record", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  let popup = await open(extension);
  const format = (value: string) => popup.evaluate(`{ const el = document.querySelector("#format"); el.value = "${value}"; el.dispatchEvent(new Event("change")); }`);
  await popup.click("#intro-close");
  await format("timeline");
  expect(await popup.text("#copy")).toBe("Copy timeline");
  expect(await popup.text("#field-count")).toBe("Activity only");
  expect(await popup.text("#summary-counts")).toBe("1 customer-facing comment · 1 internal work note · 1 field change");
  const text = await preview(popup);
  expect(text).toMatch(/^# Incident INC0010001 timeline\n/);
  expect(text).toMatch(/### \d\d:\d\d — Internal work note\n\nBy /);
  expect(text).toMatch(/after the previous event/);
  expect(text).not.toContain("**Short description:**");
  await info.attach("timeline", { body: await popup.screenshot(), contentType: "image/png" });
  await copy(popup);
  expect((await popup.evaluate<string[]>("window.copies")).at(-1)).toContain("— Internal work note");
  expect(await isOffered(popup)).toBe(false);
  await format("markdown");
  expect(await isOffered(popup)).toBe(false);
  // Nor does it hide what is new since a real one.
  await copy(popup);
  expect(await isOffered(popup)).toBe(true);
  await choose(popup, "changes");
  await format("timeline");
  expect(await isOffered(popup)).toBe(false);
  expect(await preview(popup)).toContain("Internal work note");
  await format("markdown");
  expect(await popup.text("#scope-note")).toBe("Nothing new");
  // It is remembered like any format, and redacts like any.
  await format("timeline");
  await popup.click("#redact");
  expect(await preview(popup)).toContain("- Redaction: Enabled, ");
  popup = await open(extension);
  await expect.poll(() => popup.evaluate("document.querySelector('#format').value")).toBe("timeline");
  await info.attach("timeline-popup", { body: await popup.screenshot(), contentType: "image/png" });
});

test("a copy that ends after the user went elsewhere counts for the record it was of", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const panel = await ready(await extension.openPanel());
  await panel.evaluate("{ navigator.clipboard.writeText = (text) => new Promise((done) => { window.finish = () => done(window.copies.push(text)); }); }");
  const lasts = () => panel.evaluate<string[]>("chrome.storage.session.get().then((all) => Object.keys(all).filter((key) => key.startsWith('lastExport:')))");
  const tabId = await panel.evaluate<number>("chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => tab.id)");

  await panel.click("#copy");
  const other = await extension.context.newPage();
  await expect.poll(() => panel.evaluate("document.querySelector('#record').hidden")).toBe(true);
  await panel.evaluate("window.finish()");
  await expect.poll(lasts).toEqual([`lastExport:${tabId}`]);
  await other.close();
  await extension.page.bringToFront();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  await expect.poll(() => isOffered(panel)).toBe(true);

  // To another record in the same tab.
  await panel.click("#copy");
  await extension.page.goto(`${extension.url}/problem.do`);
  await expect.poll(() => panel.text("#title")).toBe("PRB001");
  await panel.evaluate("window.finish()");
  await expect.poll(() => panel.evaluate("window.copies.length")).toBe(2);
  expect(await panel.text("#status")).toBe("");
  expect(await isOffered(panel)).toBe(false);
});

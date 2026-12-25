import { type Extension, expect, type Popup, test } from "./extension.ts";

const hidden = (popup: Popup, selector: string) => popup.evaluate<boolean>(`document.querySelector("${selector}").hidden`);
async function open(extension: Extension, path = "/incident.do"): Promise<Popup> {
  await extension.page.goto(extension.url + path);
  const panel = await extension.openPanel();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  return panel;
}
const BREAK_SAVING = "window.realSet ??= chrome.storage.local.set; chrome.storage.local.set = async () => { throw new Error('IO error'); };";
const REPAIR_SAVING = "delete chrome.storage.local.set; if (chrome.storage.local.set !== realSet) chrome.storage.local.set = realSet;";

test("says when a choice could not be saved, and saves it on another try", async ({ extension }, info) => {
  const panel = await open(extension);
  await panel.evaluate(BREAK_SAVING);
  await panel.click("#include-link");
  await expect.poll(() => hidden(panel, "#problems")).toBe(false);
  expect(await panel.text("#problems")).toMatch(/applies for now, but will be lost when this closes\. This could not be saved\./);
  expect(await panel.text("#preview")).toContain("- Link:");
  await info.attach("problem", { body: await panel.screenshot(), contentType: "image/png" });
  // Several failures of the same sort are said once, and another choice being saved does not hide them.
  await panel.click("#format");
  await panel.evaluate(REPAIR_SAVING);
  await panel.click('[data-field="state"] .pin');
  await new Promise((done) => setTimeout(done, 200));
  expect(await panel.evaluate("document.querySelectorAll('#problems p').length")).toBe(1);

  await panel.evaluate("document.querySelector('#problems button').click()");
  await expect.poll(() => hidden(panel, "#problems")).toBe(true);
  const stored = await panel.evaluate<string>("chrome.storage.local.get().then(JSON.stringify)");
  expect(JSON.parse(stored)["instance:localhost:table:incident"].includeLink).toBe(true);
});

test("keeps the form open when a preset could not be saved", async ({ extension }) => {
  const panel = await open(extension);
  await panel.evaluate(BREAK_SAVING);
  await panel.click("#preset-create");
  await panel.evaluate("document.querySelector('#preset-name').value = 'Mine'");
  await panel.click("#preset-confirm");
  await expect.poll(() => panel.text("#preset-problem")).toBe("This could not be saved.");
  expect(await hidden(panel, "#preset-form")).toBe(false);
  expect(await panel.evaluate("[...document.querySelectorAll('#preset option')].map((o) => o.text)")).toEqual(["No presets yet"]);
  await panel.evaluate(REPAIR_SAVING);
  await panel.click("#preset-confirm");
  await expect.poll(() => hidden(panel, "#preset-form")).toBe(true);
  expect(await panel.evaluate("document.querySelector('#preset').selectedOptions[0].text")).toBe("Mine");
});

test("shows no record when the settings or the policy cannot be read, until they can", async ({ extension }, info) => {
  const panel = await open(extension);
  for (const [area, message] of [["local", "Your settings could not be read."], ["managed", "Your organisation's settings could not be read."]]) {
    await panel.evaluate(`{
      window.realGet = chrome.storage.${area}.get;
      chrome.storage.${area}.get = async () => { throw new Error("IO error"); };
      document.hasFocus = () => false;
      chrome.storage.local.set({ other: Math.random() });
    }`);
    await expect.poll(() => panel.text("#message-title")).toBe(message);
    expect([await hidden(panel, "#record"), await hidden(panel, "#try-again")]).toEqual([true, false]);
    await info.attach("unreadable", { body: await panel.screenshot(), contentType: "image/png" });
    await panel.click("#try-again");
    expect(await hidden(panel, "#record")).toBe(true);
    await panel.evaluate(`chrome.storage.${area}.get = realGet`);
    await panel.click("#try-again");
    await expect.poll(() => hidden(panel, "#record")).toBe(false);
  }
  expect(await hidden(panel, "#problems")).toBe(true);
});

test("leaves nothing of the record in the panel on a tab without one", async ({ extension }) => {
  const panel = await open(extension);
  await panel.click("#redact");
  await panel.evaluate("document.querySelector('#activity-picker').open = true");
  await expect.poll(() => panel.evaluate("document.body.textContent.includes('Abel Tuter')")).toBe(true);
  const other = await extension.context.newPage();
  await other.goto("about:blank");
  await other.bringToFront();
  await expect.poll(() => panel.text("#message-title")).toContain("Click the extension's icon");
  expect((await panel.evaluate<string>("document.body.innerHTML")).match(/.{0,60}(?:INC0010001|Abel|abel@).{0,40}/g)).toBeNull();
  await extension.page.bringToFront();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  expect(await panel.text("#preview")).toContain("BEGIN RECORD CONTENT");
});

test("says when a page breaks while it is read, and carries on once it does not", async ({ extension }) => {
  const panel = await open(extension);
  // Content scripts have their own copies of built-in functions, so the page itself has to be odd: this breaks a getter they share.
  await panel.evaluate(`(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => {
      window.realQuery = Document.prototype.querySelectorAll;
      Document.prototype.querySelectorAll = Document.prototype.querySelector = () => { throw new Error("odd page"); };
      document.body.append("change");
    } });
  })()`);
  await expect.poll(() => panel.text("#message-title")).toBe("This page could not be read");
  expect(await hidden(panel, "#record")).toBe(true);
  await extension.page.reload();
  await expect.poll(() => hidden(panel, "#record"), { timeout: 10_000 }).toBe(false);
});

test("says when a chat could not be opened", async ({ extension }) => {
  const panel = await open(extension);
  await panel.evaluate(`{
    navigator.clipboard.writeText = async () => {};
    chrome.permissions.request = async () => true;
    chrome.runtime.sendMessage = async () => { throw new Error("no background script"); };
  }`);
  await panel.click("[data-chat=claude]");
  await expect.poll(() => panel.text("#status")).toBe("Not opened: Claude could not be opened. Copied to clipboard instead.");
  expect(await panel.evaluate("document.querySelector('#status').className")).toBe("failed");
});

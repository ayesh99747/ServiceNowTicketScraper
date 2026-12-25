import { CHATS } from "../../src/shared/chats.ts";
import { type Extension, expect, type Popup, test } from "./extension.ts";

test.use({ chats: "local" });

const EDITOR = `<!doctype html><div contenteditable="true" class="ProseMirror" style="width:500px;min-height:40px;white-space:pre-wrap"></div><script>
  document.querySelector("div").addEventListener("paste", (event) => { event.preventDefault(); event.currentTarget.append(event.clipboardData.getData("text/plain")); });
</script>`;

async function open(extension: Extension): Promise<Popup> {
  for (const { url } of CHATS) extension.sites[new URL(url).host] = () => EDITOR;
  await extension.page.goto(`${extension.url}/incident.do`);
  const panel = await extension.openPanel();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  await panel.click("#intro-close");
  await panel.evaluate("{ window.copies = []; navigator.clipboard.writeText = async (text) => void window.copies.push(text); }");
  return panel;
}
let marks = 0;
/** Stands in for a real policy, which only an administrator can set. The background script has none here, so what stops anything is the panel. */
async function apply(panel: Popup, aiProviders?: object, copy?: object): Promise<void> {
  const mark = `Mark ${++marks}`;
  await panel.evaluate(`{
    chrome.storage.managed.get = async (name) => (${JSON.stringify({ aiProviders, copy, prompts: [{ name: mark, text: "x" }] })});
    document.hasFocus = () => false;
    chrome.storage.local.set({ other: Math.random() });
  }`);
  await expect.poll(() => panel.evaluate(`[...document.querySelector("#prompt").options].some((o) => o.text.includes("${mark}")) && (!document.querySelector("#copy").disabled || !document.querySelector("#copy-reason").hidden)`)).toBe(true);
  await panel.evaluate("document.hasFocus = () => true"); // Or it would take its own changes for those of another window.
}
const button = (panel: Popup, state: "disabled" | "hidden") => panel.evaluate(`document.querySelector("[data-chat=claude]").${state}`);
const reason = (panel: Popup) => panel.evaluate("document.querySelector('#chats-reason').hidden ? '' : document.querySelector('#chats-reason-text').textContent");
const isAsking = (panel: Popup) => panel.evaluate("document.querySelector('#review').open");
const tabs = (extension: Extension) => extension.context.pages().length;

test("requires redaction and Privacy mode, and turns both on", async ({ extension }, info) => {
  const panel = await open(extension);
  await apply(panel, { requireRedaction: true, requirePrivacyMode: true });
  expect(await button(panel, "disabled")).toBe(true);
  expect(await reason(panel)).toBe("Your organisation requires redaction of everything it looks for and Privacy mode here.");
  await info.attach("ai-required", { body: await panel.screenshot(), contentType: "image/png" });
  await panel.click("#privacy");
  expect(await reason(panel)).toBe("Your organisation requires redaction of everything it looks for here.");
  // On, but not for all it can find.
  await panel.click("#redact");
  await panel.click("#redact-email");
  expect(await button(panel, "disabled")).toBe(true);
  await panel.click("#chats-turn-on");
  expect([await button(panel, "disabled"), await reason(panel)]).toEqual([false, ""]);
  expect(await panel.evaluate("['redact', 'redact-email', 'privacy'].map((id) => document.getElementById(id).checked)")).toEqual([true, true, true]);

  const opened = extension.context.waitForEvent("page");
  await panel.click("[data-chat=claude]");
  const box = (await opened).locator(".ProseMirror");
  await expect(box).toContainText("[EMAIL_1]");
  await expect(box).not.toContainText("abel@example.com");
});

test("offers nothing for a table that is ruled out", async ({ extension }) => {
  const panel = await open(extension);
  await apply(panel, { blockedTables: ["inc*"] });
  expect(await button(panel, "hidden")).toBe(true);
  expect(await reason(panel)).toBe("Your organisation does not allow records of this table to be opened in an AI chat.");
  await panel.click("[data-chat=claude]");
  expect(await panel.evaluate("document.querySelector('#copy').disabled")).toBe(false);
  await apply(panel, { blockedTables: ["problem"] });
  expect([await button(panel, "hidden"), await reason(panel)]).toEqual([false, ""]);
  expect(tabs(extension)).toBe(1);
});

test("shows the internal work notes and asks before pasting", async ({ extension }, info) => {
  const panel = await open(extension);
  await apply(panel, { confirmBeforePaste: true, reviewWorkNotes: true });
  await panel.click("[data-chat=claude]");
  expect(await isAsking(panel)).toBe(true);
  expect(await panel.text("#review-title")).toBe("Open in Claude?");
  expect([await panel.evaluate("document.querySelector('#chats-confirm').checked"), await panel.evaluate("document.querySelector('#chats-confirm').disabled")]).toEqual([true, true]);
  expect(await panel.text("#review-texts")).toContain("Still failing.");
  await info.attach("ai-review", { body: await panel.screenshot(), contentType: "image/png" });
  // Not without saying that they were checked.
  await panel.click("#review-agree");
  expect([await isAsking(panel), tabs(extension)]).toEqual([true, 1]);
  await panel.click("#review-read-export");
  expect([await isAsking(panel), await panel.evaluate("document.querySelector('#review-texts').textContent"), await panel.evaluate("window.copies.length")]).toEqual([false, "", 0]);

  await panel.click("[data-chat=claude]");
  expect(await panel.evaluate("document.querySelector('#review-read').checked")).toBe(false);
  await panel.click("#review-read");
  const opened = extension.context.waitForEvent("page");
  await panel.click("#review-agree");
  await expect((await opened).locator(".ProseMirror")).toContainText("Still failing.");
  expect(await isAsking(panel)).toBe(false);
});

test("asks for work notes only when there are any", async ({ extension }) => {
  const panel = await open(extension);
  await apply(panel, { reviewWorkNotes: true });
  await panel.click("[data-kind=work_note] input");
  const opened = extension.context.waitForEvent("page");
  await panel.click("[data-chat=claude]");
  await expect((await opened).locator(".ProseMirror")).toContainText("BEGIN RECORD CONTENT");
  expect(await isAsking(panel)).toBe(false);
});

test("a question about one record goes away with it", async ({ extension }) => {
  const panel = await open(extension);
  await apply(panel, { confirmBeforePaste: true, reviewWorkNotes: true });
  await panel.click("[data-chat=claude]");
  expect(await isAsking(panel)).toBe(true);
  await extension.page.goto(`${extension.url}/problem.do`);
  await expect.poll(() => isAsking(panel)).toBe(false);
  expect(await panel.evaluate("document.querySelector('#review-texts').textContent")).toBe("");
  await panel.evaluate("document.querySelector('#review-form').requestSubmit()").catch(() => {});
  expect(tabs(extension)).toBe(1);
});

test("keeps the record off the clipboard, and does not claim otherwise", async ({ extension }) => {
  const panel = await open(extension);
  await apply(panel, { allowClipboardFallback: false });
  extension.sites["claude.ai"] = () => '<!doctype html><div contenteditable="true" class="ProseMirror" style="width:500px">Draft</div>';
  const opened = extension.context.waitForEvent("page");
  await panel.click("[data-chat=claude]");
  await expect((await opened).locator("#record-to-markdown-note")).toHaveText(/already something in the chat box\. Your organisation does not let it be put on the clipboard/, { timeout: 12_000 });
  expect(await panel.evaluate("window.copies.length")).toBe(0);
  await extension.page.bringToFront(); // The panel follows the tab in front.
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  await panel.evaluate("chrome.permissions.request = async () => false");
  await panel.click("[data-chat=gemini]");
  await expect.poll(() => panel.text("#status")).toBe("Not opened: Gemini needs your permission.");
  expect(await panel.evaluate("window.copies.length")).toBe(0);
  await extension.page.bringToFront();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  await panel.click("#copy"); // This is the user's own choice, and not covered.
  await expect.poll(() => panel.evaluate("window.copies.length")).toBe(1);
});

test("blocks copying for a table in every way, and leaves the chats alone", async ({ extension }, info) => {
  const panel = await open(extension);
  /** What selecting the preview and pressing Ctrl+C would do. */
  const byHand = () => panel.evaluate(`{
    getSelection().selectAllChildren(document.querySelector("#preview"));
    document.querySelector("#preview").dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true }));
  }`);
  expect(await byHand()).toBe(true);
  await apply(panel, undefined, { blockedTables: ["inc*"] });
  expect(await panel.evaluate("document.querySelector('#copy').disabled")).toBe(true);
  expect(await panel.text("#copy-reason")).toBe("Your organisation does not allow records of this table to be copied.");
  await info.attach("copy-blocked", { body: await panel.screenshot(), contentType: "image/png" });
  await panel.click("#copy");
  await panel.evaluate("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))");
  expect(await byHand()).toBe(false);
  // What the user types is theirs.
  expect(await panel.evaluate("document.querySelector('#field-search').dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true }))")).toBe(true);
  // Something else changing must not bring it back.
  await panel.click("#privacy");
  expect(await panel.evaluate("document.querySelector('#copy').disabled")).toBe(true);

  const opened = extension.context.waitForEvent("page");
  await panel.click("[data-chat=claude]");
  await expect((await opened).locator(".ProseMirror")).toContainText("BEGIN RECORD CONTENT");
  expect(await panel.evaluate("window.copies.length")).toBe(0);

  await extension.page.bringToFront();
  await extension.page.goto(`${extension.url}/problem.do`);
  await expect.poll(() => panel.evaluate("!document.querySelector('#copy').disabled && document.querySelector('#copy-reason').hidden")).toBe(true);
});

test("the user can choose to see a summary first", async ({ extension }, info) => {
  let panel = await open(extension);
  const confirm = (state: "checked" | "disabled") => panel.evaluate(`document.querySelector("#chats-confirm").${state}`);
  expect([await confirm("checked"), await confirm("disabled")]).toEqual([false, false]);
  await panel.click("#chats-confirm");
  await panel.click("#redact");
  await panel.click("[data-chat=copilot]");
  expect(await panel.text("#review-title")).toBe("Open in Microsoft Copilot?");
  expect(await panel.text("#review-record")).toBe("Incident INC0010001");
  expect((await panel.text("#review-counts")).split("\n").map((line) => line.trim())).toEqual(["9 fields", "1 customer-facing comment", "1 internal work note", "1 field change"]);
  expect(await panel.text("#review-checks")).toMatch(/✓ Redaction enabled\s+✓ \d+ sensitive values? replaced\s+⚠ Internal work notes included/);
  const size = (await panel.text("#size")).match(/~([\d,]+) tokens/)![1];
  expect(await panel.text("#review-size")).toBe(`Estimated size: ${size} tokens`);
  expect(await panel.text("#review-agree")).toBe("Open Copilot");
  // Only an organisation asks for the notes to be ticked off.
  expect(await panel.evaluate("document.querySelector('#review-notes').hidden")).toBe(true);
  await info.attach("summary", { body: await panel.screenshot(), contentType: "image/png" });

  // Reading it first shows all of it, and opens nothing.
  await panel.click("#review-read-export");
  expect([await isAsking(panel), await panel.evaluate("document.activeElement.id"), tabs(extension)]).toEqual([false, "preview", 1]);
  await panel.click("[data-chat=copilot]");
  const opened = extension.context.waitForEvent("page");
  await panel.click("#review-agree");
  await opened;

  // Kept for next time, on any table.
  await extension.page.bringToFront();
  await extension.page.goto(`${extension.url}/problem.do`);
  await expect.poll(() => panel.text("#table")).toBe("Problem");
  expect(await confirm("checked")).toBe(true);
  // The user's own choice returns once it is no longer required.
  await panel.click("#chats-confirm");
  await apply(panel, { confirmBeforePaste: true });
  expect([await confirm("checked"), await confirm("disabled")]).toEqual([true, true]);
  await apply(panel);
  expect([await confirm("checked"), await confirm("disabled")]).toEqual([false, false]);
  await info.attach("switch", { body: await panel.screenshot(), contentType: "image/png" });
});

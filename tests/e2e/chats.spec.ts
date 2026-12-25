import { CHATS } from "../../src/shared/chats.ts";
import { pages } from "../fixtures/pages.ts";
import { type Extension, expect, test } from "./extension.ts";

/** Stand-ins for the real sites. Each notes anything that could send the message. */
const WATCH = `<script>
  window.sends = [];
  for (const type of ["keydown", "keypress", "click", "submit"]) addEventListener(type, (event) => sends.push(type), true);
</script>`;
/** Handles a paste itself, like the editors these sites use, but only once it has loaded. */
const editor = (attributes: string) => `<form><div contenteditable="true" ${attributes} style="width:500px;min-height:40px;white-space:pre-wrap"></div><button>Send</button></form><script>
  setTimeout(() => document.querySelector("[contenteditable]").addEventListener("paste", (event) => {
    event.preventDefault();
    event.currentTarget.append(event.clipboardData.getData("text/plain"));
  }), 700);
</script>`;
const PAGES: Record<string, string> = {
  chatgpt: `${WATCH}<form><textarea name="prompt" style="width:500px" maxlength="100000"></textarea><button>Send</button></form>
    <script>document.querySelector("textarea").addEventListener("input", (event) => { event.target.value = event.target.value.trimEnd() + "\\n"; });</script>`,
  claude: WATCH + editor('class="ProseMirror"'),
  gemini: WATCH + editor('class="ql-editor"'),
  // Not marked in any known way, and inside a frame.
  copilot: `${WATCH}<textarea style="display:none"></textarea><iframe src="/frame" style="width:700px;height:300px"></iframe>`,
};

const ALL_IN_REACH = "[...document.querySelectorAll('#chats button, #copy')].every((b) => { const { left, right, top, bottom } = b.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight && right <= innerWidth && b.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2)); })";
const hostOf = (url: string) => new URL(url).host;
const localUrl = (extension: Extension, url: string) => url.replace(`https://${hostOf(url)}`, `http://${hostOf(url)}.localhost:${new URL(extension.url).port}`);

async function serve(extension: Extension) {
  for (const { id, url } of CHATS) extension.sites[hostOf(url)] = (path) => `<!doctype html>${path === "/frame" ? WATCH + editor("") : PAGES[id]}`;
  await extension.page.goto(`${extension.url}/incident.do`);
}
const BOX = "[contenteditable], textarea[name=prompt]";

test.describe("with access", () => {
  test.use({ chats: "local" });
  for (const { id, name, url } of CHATS) {
    test(`pastes into ${name} without sending`, async ({ extension }) => {
      await serve(extension);
      const popup = await extension.openPopup();
      await expect.poll(() => popup.text("#title")).toBe("INC0010001");
      await popup.evaluate(`{ const s = document.querySelector("#prompt"); s.value = "summary"; s.dispatchEvent(new Event("change")); }`);
      const shown = await popup.evaluate<string>("document.querySelector('#preview').textContent");
      const opened = extension.context.waitForEvent("page");
      popup.evaluate(`navigator.clipboard.writeText = async () => {}; document.querySelector("[data-chat=${id}]").click()`).catch(() => {});
      const page = await opened;
      await page.waitForURL(localUrl(extension, url));
      const frame = id === "copilot" ? page.frameLocator("iframe") : page;
      const box = frame.locator(BOX);
      const content = () => box.evaluate((el) => (el as HTMLTextAreaElement).value ?? el.textContent);
      await expect.poll(content).toContain("BEGIN RECORD CONTENT");
      await page.waitForTimeout(1200); // Long enough to notice it pasting twice.
      const lines = (text: string) => text.replace(/Exported: .*/, "").trim();
      expect(lines((await content())!)).toBe(lines(shown));
      for (const part of page.frames()) expect(await part.evaluate("window.sends")).toEqual([]);
      expect(page.url()).toBe(localUrl(extension, url));
    });
  }

  test("never asks for access, and leaves the chat unread by a pinned panel", async ({ extension }) => {
    await serve(extension);
    const panel = await extension.openPanel();
    await expect.poll(() => panel.text("#title")).toBe("INC0010001");
    // Chrome answers at once when there is nothing to ask.
    const origins = JSON.stringify(CHATS.flatMap((chat) => chat.origins.map((origin) => origin.replace("https://", "http://").replace("/*", ".localhost/*"))));
    expect(await panel.evaluate(`chrome.permissions.contains({ origins: ${origins} })`)).toBe(true);
    expect(await panel.evaluate(`Promise.race([chrome.permissions.request({ origins: ${origins} }), new Promise((done) => setTimeout(done, 1500, "asked"))])`)).toBe(true);
    await panel.evaluate(`{
      const original = chrome.scripting.executeScript;
      window.reads = 0;
      chrome.scripting.executeScript = (...args) => { window.reads++; return original(...args); };
      navigator.clipboard.writeText = async () => {};
    }`);
    const opened = extension.context.waitForEvent("page");
    await panel.click("[data-chat=claude]");
    const page = await opened;
    await expect(page.locator(BOX)).toContainText("BEGIN RECORD CONTENT");
    await page.waitForTimeout(1800); // Longer than it waits before looking at a page again.
    expect(await panel.evaluate("window.reads")).toBe(0);
    expect(await panel.evaluate("document.querySelector('#record').hidden")).toBe(true);
    await extension.page.bringToFront();
    await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  });

  test("waits for the user to sign in, and pastes nowhere else", async ({ extension }) => {
    await serve(extension);
    const chat = extension.sites["claude.ai"]!;
    let signedIn = false;
    extension.sites["claude.ai"] = (path) => (signedIn ? chat(path) : `${extension.url}/sign-in`);
    extension.sites[hostOf(extension.url)] = (path) => (path === "/sign-in" ? "<!doctype html><textarea style='width:500px'></textarea>" : pages[path]!);
    const popup = await extension.openPopup();
    await expect.poll(() => popup.text("#title")).toBe("INC0010001");
    const opened = extension.context.waitForEvent("page");
    popup.evaluate(`navigator.clipboard.writeText = async () => {}; document.querySelector("[data-chat=claude]").click()`).catch(() => {});
    const page = await opened;
    await page.waitForURL("**/sign-in");
    await page.waitForTimeout(1500);
    expect(await page.locator("textarea").inputValue()).toBe("");
    signedIn = true;
    await page.goto(localUrl(extension, "https://claude.ai/new"));
    await expect(page.locator(BOX)).toContainText("BEGIN RECORD CONTENT");
  });
});

test.describe("where the user limited access", () => {
  test.use({ chats: "refused" });
  test("shows the four chats, and opens none", async ({ extension }, info) => {
  await serve(extension);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  expect(await popup.evaluate("[...document.querySelectorAll('#chats button')].map((b) => b.textContent)")).toEqual(["ChatGPT", "Claude", "Gemini", "Microsoft Copilot"]);
  await expect.poll(() => popup.evaluate("[...document.querySelectorAll('#chats img')].every((img) => img.naturalWidth > 0)")).toBe(true);
  // This popup is cut short, and the panel is narrow. None may be cut off or covered.
  expect(await popup.evaluate(ALL_IN_REACH)).toBe(true);
  await info.attach("chats", { body: await popup.screenshot(), contentType: "image/png" });
  await popup.evaluate("chrome.permissions.request = async () => false; navigator.clipboard.writeText = async () => {};");
  await popup.click("[data-chat=claude]");
  await expect.poll(() => popup.text("#status")).toBe("Not opened: Claude needs your permission. Copied to clipboard instead.");
  expect(extension.context.pages()).toHaveLength(1);
  expect(await popup.evaluate("chrome.storage.session.get().then((all) => Object.keys(all))")).toEqual([]);
  });
});

test("keeps the chats in reach when pinned", async ({ extension }, info) => {
  await serve(extension);
  const panel = await extension.openPanel();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  await expect.poll(() => panel.evaluate(ALL_IN_REACH)).toBe(true);
  await info.attach("chats-panel", { body: await panel.screenshot(), contentType: "image/png" });
});

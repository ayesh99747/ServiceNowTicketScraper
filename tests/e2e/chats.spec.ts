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
    <script>{
      // Like React: it notes what scripts of the page set, takes input for real only if it differs from that, and puts the old text back otherwise.
      const box = document.querySelector("textarea");
      const { get, set } = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
      let noted = "";
      Object.defineProperty(box, "value", { configurable: true, get() { return get.call(this); }, set(text) { noted = text; set.call(this, text); } });
      box.addEventListener("input", () => { box.value = get.call(box) === noted ? "" : get.call(box).trimEnd() + "\\n"; });
    }</script>`,
  claude: WATCH + editor('class="ProseMirror"'),
  gemini: WATCH + editor('class="ql-editor"'),
  // Inside a frame, next to a box that is not for this.
  copilot: `${WATCH}<textarea style="display:none"></textarea><iframe src="/frame" style="width:700px;height:300px"></iframe>`,
};

const ALL_IN_REACH = "[...document.querySelectorAll('#chats [data-chat], #copy')].every((b) => { const { left, right, top, bottom } = b.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight && right <= innerWidth && b.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2)); })";
const hostOf = (url: string) => new URL(url).host;
const localUrl = (extension: Extension, url: string) => url.replace(`https://${hostOf(url)}`, `http://${hostOf(url)}.localhost:${new URL(extension.url).port}`);

async function serve(extension: Extension) {
  for (const { id, url } of CHATS) extension.sites[hostOf(url)] = (path) => `<!doctype html>${path === "/frame" ? WATCH + editor('id="m365-chat-editor-target-element"') : PAGES[id]}`;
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
      const shown = await popup.preview();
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

/** Boxes that are not the chat's, and larger than it would be. */
const UNRELATED = `${WATCH}<label>Feedback <textarea style="width:700px;height:200px">Half-written</textarea></label><textarea style="width:600px;height:300px"></textarea><div contenteditable="true" style="width:600px;height:300px"></div>`;
const EVERYTHING_TYPED = "[...document.querySelectorAll('textarea, [contenteditable]')].map((el) => el.value ?? el.textContent).join('|')";

test.describe("only into the chat that was opened", () => {
  test.use({ chats: "local" });
  /** Clicks the button for Claude in a pinned panel, which stays to hear how it ends. */
  async function send(extension: Extension, content: string, id: "claude" | "chatgpt" = "claude") {
    await serve(extension);
    extension.sites[id === "claude" ? "claude.ai" : "chatgpt.com"] = () => `<!doctype html>${content}`;
    const panel = await extension.openPanel();
    await expect.poll(() => panel.text("#title")).toBe("INC0010001");
    await panel.evaluate("navigator.clipboard.writeText = async () => {}");
    const opened = extension.context.waitForEvent("page");
    await panel.click(`[data-chat=${id}]`);
    return { panel, page: await opened };
  }
  const note = "#record-to-markdown-note";

  test("leaves other boxes alone, and can be told to stop", async ({ extension }, info) => {
    const { panel, page } = await send(extension, UNRELATED);
    await expect(page.locator(note)).toContainText("once the chat box is ready", { timeout: 12_000 });
    expect(await page.evaluate(EVERYTHING_TYPED)).toBe("Half-written||");
    await info.attach("chat-note", { body: await page.screenshot(), contentType: "image/png" });
    await page.locator(note).getByRole("button", { name: "Don't paste" }).click();
    await expect(page.locator(note)).toHaveCount(0);
    // The right box turns up after all.
    await page.evaluate("{ const box = document.createElement('div'); box.className = 'ProseMirror'; box.contentEditable = 'true'; box.style.cssText = 'width:500px;height:40px'; box.addEventListener('paste', (e) => { e.preventDefault(); box.append('PASTED'); }); document.body.append(box); }");
    await page.waitForTimeout(1500);
    expect(await page.evaluate(EVERYTHING_TYPED)).toBe("Half-written|||");
    expect(await panel.evaluate("document.querySelector('#problems').hidden")).toBe(true); // The user's own doing.
  });

  test("never adds to a draft", async ({ extension }, info) => {
    const { panel, page } = await send(extension, `${WATCH}<div contenteditable="true" class="ProseMirror" style="width:500px;height:40px"><p>My draft</p></div>`);
    await expect(page.locator(note)).toContainText("already something in the chat box", { timeout: 12_000 });
    expect(await page.evaluate(EVERYTHING_TYPED)).toBe("My draft");
    await expect.poll(() => panel.text("#problems")).toContain("Not pasted into Claude, because there was already something in the chat box.");
    await info.attach("not-pasted", { body: await panel.screenshot(), contentType: "image/png" });
  });

  const lastExports = (panel: { evaluate<T>(code: string): Promise<T> }) => panel.evaluate<string[]>("chrome.storage.session.get().then((all) => Object.keys(all).filter((key) => key.startsWith('lastExport:')))");
  const box = (draft: string, script = "") => `${WATCH}<textarea name="prompt" style="width:500px">${draft}</textarea><script>{ const box = document.querySelector("textarea"); ${script} }</script>`;

  test("does not take a draft that begins the same for the record", async ({ extension }) => {
    // Everything up to the record itself is the same in every export with this prompt.
    const prompt = `Look into this. ${"Give the evidence for each step. ".repeat(12)}`;
    await serve(extension);
    const popup = await extension.openPopup();
    await expect.poll(() => popup.text("#title")).toBe("INC0010001");
    await popup.evaluate(`chrome.storage.local.set({ prompts: [{ id: "own", name: "Own", text: ${JSON.stringify(prompt)} }], output: { format: "markdown", promptId: "own" } })`);
    const draft = `# Task\n\n${prompt}\n\nAbout another record`;
    const { panel, page } = await send(extension, box(draft), "chatgpt");
    await expect(page.locator(note)).toContainText("already something in the chat box", { timeout: 12_000 });
    expect(await page.locator("textarea").inputValue()).toBe(draft);
    expect(await lastExports(panel)).toEqual([]);
  });

  test("says so when the chat box keeps only part of the record", async ({ extension }) => {
    const { panel, page } = await send(extension, box("", "box.addEventListener('input', () => { box.value = box.value.slice(0, 600); });"), "chatgpt");
    await expect(page.locator(note)).toContainText("does not hold exactly what was exported", { timeout: 12_000 });
    expect((await page.locator("textarea").inputValue()).length).toBe(600);
    await expect.poll(() => panel.text("#problems")).toContain("Pasted into ChatGPT, but its chat box does not hold exactly what was exported.");
    expect(await lastExports(panel)).toEqual([]);
  });

  test("soon gives up on a chat box that takes no paste", async ({ extension }) => {
    const { panel, page } = await send(extension, `${WATCH}<div contenteditable="true" class="ProseMirror" style="width:500px;height:40px"></div>`);
    await expect(page.locator(note)).toContainText("did not take it. It should be on your clipboard", { timeout: 15_000 });
    expect(await page.evaluate(EVERYTHING_TYPED)).toBe("");
    await expect.poll(() => panel.text("#problems")).toContain("its chat box did not take it");
  });

  test("still explains itself after a sign-in page that it may not touch", async ({ extension }) => {
    const { page } = await send(extension, UNRELATED);
    await page.goto(`${extension.url}/incident.do`);
    await page.waitForTimeout(5000); // Past the time of the note.
    await expect(page.locator(note)).toHaveCount(0);
    await page.goto(localUrl(extension, "https://claude.ai/new"));
    await expect(page.locator(note)).toContainText("once the chat box is ready", { timeout: 5000 });
  });

  for (const [what, address] of [["another chat site", "https://gemini.google.com/app"], ["an earlier conversation", "https://claude.ai/chat/1"], ["one under another account", "https://claude.ai/u/1/chat/1"]] as const) {
    test(`stops when the tab moves to ${what}`, async ({ extension }) => {
      const { panel, page } = await send(extension, UNRELATED);
      await page.waitForLoadState();
      if (address.includes("claude")) extension.sites["claude.ai"] = () => `<!doctype html>${PAGES["claude"]}`;
      await page.goto(localUrl(extension, address));
      await expect(page.locator(note)).toContainText("not the new chat that was opened", { timeout: 12_000 });
      expect(await page.locator(BOX).first().textContent()).toBe("");
      await expect.poll(() => panel.text("#problems")).toContain("the tab moved on");
      // Nor when it comes back.
      extension.sites["claude.ai"] = () => `<!doctype html>${PAGES["claude"]}`;
      await page.goto(localUrl(extension, "https://claude.ai/new"));
      await page.waitForTimeout(1800);
      expect(await page.locator(BOX).textContent()).toBe("");
    });
  }

  test("pastes nothing when the organisation's policy cannot be read", async ({ extension }) => {
    await serve(extension);
    const panel = await extension.openPanel();
    await expect.poll(() => panel.text("#title")).toBe("INC0010001");
    await panel.evaluate("{ chrome.storage.managed.get = async () => { throw new Error('IO error'); }; chrome.storage.local.set({ other: 1 }); window.copies = 0; navigator.clipboard.writeText = async () => void window.copies++; }");
    await expect.poll(() => panel.text("#message-title")).toBe("Your organisation's settings could not be read.");
    await panel.click("[data-chat=claude]");
    await panel.click("#copy");
    await new Promise((done) => setTimeout(done, 800));
    expect(extension.context.pages()).toHaveLength(1);
    expect(await panel.evaluate("window.copies")).toBe(0);
  });
});

test.describe("where the user limited access", () => {
  test.use({ chats: "refused" });
  test("shows the four chats, and opens none", async ({ extension }, info) => {
  await serve(extension);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  expect(await popup.evaluate("[...document.querySelectorAll('#chats [data-chat]')].map((b) => b.textContent)")).toEqual(["ChatGPT", "Claude", "Gemini", "Microsoft Copilot"]);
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

test("offers only the chats the organisation allows", async ({ extension }, info) => {
  await serve(extension);
  const panel = await extension.openPanel();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  const shown = () => panel.evaluate("[...document.querySelectorAll('#chats [data-chat]')].filter((b) => b.offsetParent).map((b) => b.dataset.chat)");
  expect(await shown()).toHaveLength(4);
  const setPolicy = (chats: unknown) => panel.evaluate(`{ chrome.storage.managed.get = async () => (${JSON.stringify(chats ? { aiProviders: { allowed: chats } } : {})}); chrome.storage.local.set({ other: Math.random() }); }`);
  await setPolicy(["copilot"]);
  await expect.poll(shown).toEqual(["copilot"]);
  await info.attach("one-chat", { body: await panel.screenshot(), contentType: "image/png" });
  await setPolicy([]);
  await expect.poll(() => panel.evaluate("document.querySelector('#chats').offsetParent")).toBeNull();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  await setPolicy(undefined);
  await expect.poll(shown).toHaveLength(4);
});

test("keeps the chats in reach when pinned", async ({ extension }, info) => {
  await serve(extension);
  const panel = await extension.openPanel();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  await expect.poll(() => panel.evaluate(ALL_IN_REACH)).toBe(true);
  await info.attach("chats-panel", { body: await panel.screenshot(), contentType: "image/png" });
});

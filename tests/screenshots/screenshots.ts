import { mkdir, writeFile } from "node:fs/promises";
import { type Extension, expect, type Popup, test } from "../e2e/extension.ts";
import { demo, followUp } from "./demo.ts";

/** Each takes pictures of the real extension on made-up records. They are not compared with anything: look at them before you commit them. */

test.use({ chats: "local", flags: ["--screen-info={3200x2400 devicePixelRatio=2}"] });

const at = (extension: Extension, path: string) => `${extension.url.replace("localhost", "acme.localhost")}${path}`;
async function visit(extension: Extension, path: string, number: string, where: "openPopup" | "openPanel" = "openPopup"): Promise<Popup> {
  extension.sites["acme"] = (wanted) => demo[wanted] ?? "";
  await extension.page.goto(at(extension, path));
  const popup = await extension[where]();
  await extension.closeDevTools();
  await expect.poll(() => popup.text("#title")).toBe(number);
  await popup.evaluate(`{
    navigator.clipboard.writeText = async () => {};
    if (!document.querySelector("#intro").hidden) document.querySelector("#intro-close").click();
    // The address is that of the test server.
    const link = document.querySelector("#include-link");
    if (link.checked) link.click();
  }`);
  return popup;
}
const set = (popup: Popup, id: string, value: string) => popup.evaluate(`{ const el = document.querySelector("#${id}"); el.value = "${value}"; for (const type of ["input", "change"]) el.dispatchEvent(new Event(type)); }`);
/** Scrolls the preview so that the line with this text is at the top. */
const showLine = (popup: Popup, text: string) => popup.evaluate(`{
  const pre = document.querySelector("#preview");
  const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode()); ) {
    const i = node.data.indexOf(${JSON.stringify(text)});
    if (i < 0) continue;
    const range = document.createRange();
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    pre.scrollTop += range.getBoundingClientRect().top - pre.getBoundingClientRect().top - 12;
    break;
  }
}`);

async function shoot(popup: Popup, name: string, { size = "780,580", themes = ["light"] }: { size?: string; themes?: string[] } = {}, prepare: () => Promise<unknown> = async () => {}): Promise<void> {
  // It grows to its size once there is something in it.
  if (size) await expect.poll(() => popup.evaluate("[innerWidth, innerHeight].join()")).toBe(size);
  await prepare();
  await mkdir("docs/images", { recursive: true });
  for (const theme of themes) {
    // Not with the list in the title bar, which would then say so in the picture.
    await popup.evaluate(`document.activeElement.blur(); document.documentElement.dataset.theme = "${theme}"; new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
    await writeFile(`docs/images/${name}${themes.length > 1 ? `-${theme}` : ""}.png`, await popup.screenshot());
  }
}
const add = async (popup: Popup, count: number) => {
  await popup.click("#collect");
  await expect.poll(() => popup.text("header.record-only .open-collection")).toBe(`Collection (${count})`);
};

test("the popup, a review and what changed", async ({ extension }) => {
  let popup = await visit(extension, "/incident.do", "INC0012345");
  await popup.preview();
  await shoot(popup, "popup", { themes: ["light", "dark"] }, () => showLine(popup, "## Record details"));
  await popup.click("#activity-narrow summary");
  await shoot(popup, "activity", {}, async () => {
    await popup.evaluate("document.querySelector('#activity-narrow').scrollIntoView()");
    await showLine(popup, "## Activity");
  });
  await popup.click("#activity-narrow summary");
  await popup.click("#redact");
  await popup.click("#chats-confirm");
  await popup.click("[data-chat=claude]");
  await expect.poll(() => popup.evaluate("document.querySelector('#review').open")).toBe(true);
  await shoot(popup, "review");
  await popup.click("#review-read-export");
  await popup.click("#chats-confirm");
  await popup.click("#redact");
  await popup.click("#copy");
  await extension.page.evaluate((html) => document.querySelector("#sn_form_inline_stream_entries")!.insertAdjacentHTML("afterbegin", html), followUp);
  await expect.poll(() => popup.evaluate("document.querySelector('#changes-review').hidden")).toBe(false);
  await popup.click("#changes-review");
  await shoot(popup, "changes", {}, () => showLine(popup, "## Activity"));
});

test("redaction and the timeline", async ({ extension }) => {
  const popup = await visit(extension, "/incident.do", "INC0012345");
  await popup.click("#redact");
  await popup.preview();
  await popup.click("#only-redacted");
  await shoot(popup, "redaction");
  await popup.click("#only-redacted");
  await popup.click("#redact");
  await set(popup, "format", "timeline");
  await shoot(popup, "timeline", {}, () => showLine(popup, "### 09:22"));
});

test("the collection", async ({ extension }) => {
  await add(await visit(extension, "/incident.do", "INC0012345"), 1);
  await add(await visit(extension, "/incident2.do", "INC0012351"), 2);
  const popup = await visit(extension, "/problem.do", "PRB0040021");
  await add(popup, 3);
  await popup.click("header.record-only .open-collection");
  await expect.poll(() => popup.evaluate("document.querySelectorAll('#collection-list li').length")).toBe(3);
  await popup.evaluate("document.querySelector('#collection-list li:nth-child(1) [data-act=primary]').click()");
  await expect.poll(() => popup.text("#collection-list li:nth-child(1)")).toContain("primary");
  await set(popup, "collection-about", "Both incidents were caused by PRB0040021");
  await popup.preview();
  await expect.poll(() => popup.preview()).toContain("caused by PRB0040021");
  await shoot(popup, "collection");
  await popup.click("#collection-compare");
  await shoot(popup, "comparison");
});

test("where to install it", async ({ extension }) => {
  const { page } = extension;
  await page.setViewportSize({ width: 900, height: 420 });
  await page.goto("chrome://extensions");
  await page.evaluate("chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true })");
  await expect(page.getByRole("button", { name: "Load unpacked" })).toBeVisible();
  await page.waitForTimeout(1000); // It slides in.
  await mkdir("docs/images", { recursive: true });
  await page.screenshot({ path: "docs/images/extensions.png" });
});

test("the panel", async ({ extension }) => {
  const panel = await visit(extension, "/incident.do", "INC0012345", "openPanel");
  await shoot(panel, "panel", { size: "" }, () => panel.evaluate("document.querySelector('.columns').scrollTop = 0"));
});

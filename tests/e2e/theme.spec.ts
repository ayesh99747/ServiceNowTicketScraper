import { type Extension, expect, type Popup, test } from "./extension.ts";

const LIGHT = ["rgb(255, 255, 255)", "none"];
const DARK = ["rgb(3, 45, 66)", "invert(1)"];
/** The background, and what is done to a logo that is black. Said each time, since the browser forgets it for a moment after a screenshot. */
async function look(popup: Popup, computer: "light" | "dark"): Promise<string[]> {
  await popup.prefers(computer);
  return popup.evaluate("[getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('[data-chat=chatgpt] img')).filter]");
}
const chosen = (popup: Popup) => popup.evaluate<string>("document.querySelector('header .theme').value");
const choose = (popup: Popup, theme: string) => popup.evaluate(`{ const el = document.querySelector("header .theme"); el.value = "${theme}"; el.dispatchEvent(new Event("change")); }`);
async function open(extension: Extension, where: "openPopup" | "openPanel" = "openPopup"): Promise<Popup> {
  const popup = await extension[where]();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  return popup;
}

test("follows the computer until the user chooses, and remembers that", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const shoot = async (popup: Popup, name: string) => info.attach(name, { body: await popup.screenshot(), contentType: "image/png" });
  let popup = await open(extension);
  expect(await chosen(popup)).toBe("auto");
  await expect.poll(() => look(popup, "light")).toEqual(LIGHT);
  await expect.poll(() => look(popup, "dark")).toEqual(DARK);
  await choose(popup, "light");
  await expect.poll(() => look(popup, "dark")).toEqual(LIGHT);
  await shoot(popup, "theme-light");
  await choose(popup, "dark");

  popup = await open(extension);
  expect(await chosen(popup)).toBe("dark");
  await expect.poll(() => look(popup, "light")).toEqual(DARK);
  await shoot(popup, "theme-dark");
  await choose(popup, "auto");
  await expect.poll(() => look(popup, "light")).toEqual(LIGHT);
  await choose(popup, "light");

  // The panel goes by the same choice.
  const panel = await open(extension, "openPanel");
  await expect.poll(() => look(panel, "dark")).toEqual(LIGHT);
  await shoot(panel, "theme-panel");
});

test("everything to click has a name and is large enough", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  /** What is on show and falls short, by its identifier or text. */
  const flaws = (popup: Popup) =>
    popup.evaluate<string[]>(`[...document.querySelectorAll("button, select, summary, textarea, input")].filter((el) => el.checkVisibility({ visibilityProperty: true })).flatMap((el) => {
      const isBox = el.type === "checkbox";
      const { width, height } = ((isBox && el.closest("label")) || el).getBoundingClientRect();
      const name = el.ariaLabel || [...(el.labels ?? [])].map((label) => label.innerText).join("").trim() || (el.matches("button, summary") && el.innerText.trim());
      const what = el.id || el.className || el.innerText;
      return [...(name ? [] : [what + " has no name"]), ...(width >= 23.9 && height >= 23.9 ? [] : [what + " is " + width.toFixed() + " by " + height.toFixed()])];
    })`);
  let popup = await open(extension);
  await popup.click("#redact");
  await popup.evaluate("for (const el of document.querySelectorAll('details')) el.open = true; document.querySelector('#prompt-edit').click(); document.querySelector('#preset-import').click(); document.querySelector('#preset-create').click()");
  expect(await flaws(popup)).toEqual([]);
  await popup.click("#collect");
  await expect.poll(() => popup.text("header.record-only .open-collection")).toBe("Collection (1)");
  await popup.click("#copy"); // Brings up what is new since.
  expect(await flaws(popup)).toEqual([]);
  await popup.click("header.record-only .open-collection");
  await expect.poll(() => popup.evaluate("document.querySelector('#collection-list').checkVisibility()")).toBe(true);
  expect(await flaws(popup)).toEqual([]);

  const panel = await open(extension, "openPanel");
  expect(await flaws(panel)).toEqual([]);
  // The Tab key goes through the title bar in the order it is read.
  expect(await panel.evaluate(`{
    const at = [...document.querySelectorAll("header.record-only :is(button, select):not([hidden])")].map((el) => el.getBoundingClientRect());
    at.every((box, i) => !i || box.top > at[i - 1].bottom - 5 || (box.left > at[i - 1].left && Math.abs(box.top - at[i - 1].top) < 12));
  }`)).toBe(true);
  await info.attach("theme-panel-collection", { body: await panel.screenshot(), contentType: "image/png" });
});

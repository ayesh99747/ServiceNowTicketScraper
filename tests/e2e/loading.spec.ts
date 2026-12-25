import { VIRTUAL_PATH, WORKSPACE_PATH } from "../fixtures/workspace.ts";
import { type Extension, expect, type Popup, test } from "./extension.ts";

const visible = (popup: Popup, id: string) => popup.evaluate<boolean>(`document.querySelector("${id}").checkVisibility()`);
const FORM = `[...document.querySelector("macroponent-shell").shadowRoot.querySelectorAll("sn-record-page")].at(-1).shadowRoot.querySelector("now-record-form-section-column-layout")`;
const scrollTop = (extension: Extension) => extension.page.evaluate<number>(`${FORM}.scrollTop`);
/** Notes every state of the progress, since it moves on faster than a test can look. */
const follow = (popup: Popup) =>
  popup.evaluate(`{
    window.steps = [];
    const text = (id) => document.querySelector("#loading-" + id).textContent;
    const note = () => {
      if (document.querySelector("#loading").hidden) return;
      const bar = document.querySelector("#loading-bar");
      const step = [text("fields"), text("activity"), text("percent"), bar.hasAttribute("value") ? bar.value : null, document.querySelector("#notice").hidden];
      if (JSON.stringify(step) !== JSON.stringify(steps.at(-1))) steps.push(step);
    };
    new MutationObserver(note).observe(document.querySelector("#loading"), { subtree: true, childList: true, attributes: true, characterData: true });
  }`);
type Step = [string, string, string, number | null, boolean];
async function open(extension: Extension, path: string): Promise<Popup> {
  await extension.page.goto(extension.url + path);
  const popup = await extension.openPopup();
  await expect.poll(() => visible(popup, "#load-rest")).toBe(true);
  await follow(popup);
  return popup;
}
const loadedFields = async (popup: Popup) => Number(await popup.evaluate("document.querySelectorAll('#fields [data-field]').length - [...document.querySelectorAll('#fields .value')].filter((v) => v.textContent === 'Not loaded').length"));

test("shows how much has loaded, until everything has", async ({ extension }, info) => {
  const popup = await open(extension, WORKSPACE_PATH);
  expect(await visible(popup, "#loading")).toBe(false);
  await popup.evaluate("document.querySelector('#load-rest').focus()");
  await popup.click("#load-rest");
  await expect.poll(() => visible(popup, "#loading")).toBe(true);
  expect(await popup.evaluate("document.activeElement.id")).toBe("load-cancel");
  await info.attach("loading", { body: await popup.screenshot(), contentType: "image/png" });
  await expect.poll(() => visible(popup, "#loading"), { timeout: 12_000 }).toBe(false);
  expect(await visible(popup, "#notice")).toBe(false);
  expect(await popup.evaluate("document.activeElement.id")).toBe("preview-toggle");

  const steps = await popup.evaluate<Step[]>("window.steps");
  const percents = steps.map((step) => step[3]!);
  expect(percents.length).toBeGreaterThan(3);
  expect(percents).toEqual(percents.toSorted((a, b) => a - b));
  expect(percents[0]).toBeLessThan(100);
  expect(steps.at(-1)!.slice(1, 4)).toEqual(["Activity loaded: 20 / 20", "100%", 100]);
  expect(steps.every(([fields, , percent, value, warningsHidden]) => /^Fields loaded: \d+ \/ \d+$/.test(fields) && percent === `${value}%` && warningsHidden)).toBe(true);
});

test("cancels, keeps what was loaded, puts the page back and can go on", async ({ extension }, info) => {
  await extension.page.goto(extension.url + WORKSPACE_PATH);
  await extension.page.evaluate(`${FORM}.scrollTop = 37`);
  const popup = await extension.openPopup();
  await expect.poll(() => visible(popup, "#load-rest")).toBe(true);
  const before = await loadedFields(popup);
  await popup.click("#load-rest");
  await expect.poll(() => loadedFields(popup), { intervals: [10] }).toBeGreaterThan(before);
  await popup.click("#load-cancel");
  expect(await popup.evaluate("document.querySelector('#load-cancel').disabled")).toBe(true);
  await expect.poll(() => visible(popup, "#loading"), { timeout: 1000 }).toBe(false);
  expect(await popup.text("#load-stopped")).toContain("Loading was cancelled");
  expect(await scrollTop(extension)).toBe(37);
  const kept = await loadedFields(popup);
  expect(kept).toBeGreaterThan(before);
  await info.attach("cancelled", { body: await popup.screenshot(), contentType: "image/png" });

  await extension.page.waitForTimeout(800); // Long enough to notice it carrying on.
  expect(await scrollTop(extension)).toBe(37);
  expect(await loadedFields(popup)).toBe(kept);
  expect(await popup.evaluate("document.querySelector('#preview').textContent")).toContain("- Completeness: Partial");

  await popup.click("#load-rest");
  await expect.poll(() => popup.evaluate("document.querySelector('#load-cancel').textContent + document.querySelector('#load-cancel').disabled")).toBe("Cancelfalse");
  await expect.poll(() => popup.evaluate("document.querySelector('#preview').textContent"), { timeout: 12_000 }).toContain("- Completeness: No gaps detected");
  await expect.poll(() => visible(popup, "#loading")).toBe(false);
  expect(await visible(popup, "#notice")).toBe(false); // Nor does it still say it was cancelled.
});

test("counts up without a percentage when the page hides its total", async ({ extension }, info) => {
  await extension.page.goto(extension.url + VIRTUAL_PATH);
  const panel = await extension.openPanel();
  await expect.poll(() => visible(panel, "#load-rest")).toBe(true);
  await follow(panel);
  await panel.click("#load-rest");
  await expect.poll(() => panel.text("#loading-activity"), { intervals: [10] }).toMatch(/^Activity loaded: \d+ so far$/);
  await info.attach("loading-panel", { body: await panel.screenshot(), contentType: "image/png" });
  expect(await panel.evaluate("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
  await expect.poll(() => visible(panel, "#loading"), { timeout: 12_000 }).toBe(false);
  const steps = await panel.evaluate<Step[]>("window.steps");
  expect(steps[0]!.slice(2, 4)).toEqual(["", null]);
  expect(await panel.text("#activity-summary")).toBe("30 of 30 entries selected");
});

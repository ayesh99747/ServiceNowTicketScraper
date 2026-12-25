import { type Extension, expect, type Popup, test } from "./extension.ts";

const at = (extension: Extension, instance: string, path = "/incident.do") => `http://${instance}.localhost:${new URL(extension.url).port}${path}`;
async function open(extension: Extension, instance: string, path?: string): Promise<Popup> {
  await extension.page.goto(at(extension, instance, path));
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).not.toBe("");
  return popup;
}
const count = (popup: Popup) => popup.text("#field-count");
const isPinned = (popup: Popup, field: string) => popup.evaluate<string>(`document.querySelector('[data-field=${field}] .pin').getAttribute("aria-pressed")`);

test("each instance has settings of its own, without being asked", async ({ extension }) => {
  let popup = await open(extension, "dev");
  await popup.click("#deselect-all");
  await popup.click('[data-field="caller_id"] .pin');
  expect(await popup.evaluate("chrome.storage.local.get().then((all) => Object.keys(all).sort())")).toEqual(["instance:dev.localhost:pinned:incident", "instance:dev.localhost:table:incident"]);

  popup = await open(extension, "prod");
  expect([await count(popup), await isPinned(popup, "caller_id")]).toEqual(["10 of 10 fields", "false"]);
  await popup.click('[data-field="state"] input');
  popup = await open(extension, "dev");
  expect([await count(popup), await isPinned(popup, "caller_id")]).toEqual(["0 of 10 fields", "true"]);
  popup = await open(extension, "prod");
  expect(await count(popup)).toBe("9 of 10 fields");
});

test("a pinned panel changes settings with the instance, on the same table", async ({ extension }) => {
  const { page } = extension;
  await page.goto(at(extension, "prod"));
  const panel = await extension.openPanel();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  await panel.click("#deselect-all");
  const second = await extension.context.newPage();
  await second.goto(at(extension, "dev"));
  await extension.clickIcon(at(extension, "dev"));
  await expect.poll(() => count(panel)).toBe("10 of 10 fields");
  await panel.click('[data-field="state"] input');
  await page.bringToFront();
  await expect.poll(() => count(panel)).toBe("0 of 10 fields");
  await second.bringToFront();
  await expect.poll(() => count(panel)).toBe("9 of 10 fields");
});

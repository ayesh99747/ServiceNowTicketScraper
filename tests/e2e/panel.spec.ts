import { expect, test } from "./extension.ts";

test("stays open beside the page and follows it to another record", async ({ extension }, info) => {
  const { page } = extension;
  await page.goto(`${extension.url}/incident.do`);
  const panel = await extension.openPanel();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  await expect.poll(() => extension.isOpen("/popup.html")).toBe(false);
  await info.attach("panel", { body: await panel.screenshot(), contentType: "image/png" });

  expect(await panel.evaluate("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
  expect(await panel.evaluate("document.querySelector('#copy').getBoundingClientRect().bottom <= innerHeight")).toBe(true);

  await page.mouse.click(300, 300);
  await page.goto(`${extension.url}/problem.do`);
  await expect.poll(() => panel.text("#preview"), { timeout: 10_000 }).toMatch(/- Table: .*problem/i);
  expect(await extension.isOpen("/panel.html")).toBe(true);
});

test("does not keep offering a record that is no longer on the page", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const panel = await extension.openPanel();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  await extension.page.goto(`${extension.url}/incident_list.do`);
  await expect.poll(() => panel.text("#message-title")).toBe("No record found on this page");
  expect(await panel.evaluate("document.querySelector('#record').hidden")).toBe(true);
});

test("follows the active tab, and reads a new one once its icon is clicked", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const panel = await extension.openPanel();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");

  // Opened by the user rather than by the first page, so it has not been granted access.
  const second = await extension.context.newPage();
  await second.goto(`${extension.url}/problem.do`);
  await second.bringToFront();
  await expect.poll(() => panel.text("#message-title")).toContain("Click the extension's icon");

  await extension.clickIcon("/problem.do");
  await expect.poll(() => panel.text("#preview")).toMatch(/- Table: .*problem/i);
  await expect.poll(() => extension.isOpen("/popup.html")).toBe(false);

  await extension.page.bringToFront();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
});

test("unpins, after which the icon opens the popup again", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const panel = await extension.openPanel();
  await expect.poll(() => panel.text("header .toggle-panel")).toBe("Unpin");
  panel.click("header .toggle-panel").catch(() => {});
  await expect.poll(() => extension.isOpen("/panel.html")).toBe(false);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
});

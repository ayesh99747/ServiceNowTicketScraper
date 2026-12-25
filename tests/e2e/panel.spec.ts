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

test("reads the next page as soon as it has loaded", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const panel = await extension.openPanel();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  // Without the timer that looks again after a while, only the page's own signal is left.
  await panel.evaluate("{ const original = setTimeout; window.setTimeout = (work, ms, ...rest) => (ms === 1500 ? 0 : original(work, ms, ...rest)); }");
  await extension.page.goto(`${extension.url}/problem.do`);
  await expect.poll(() => panel.text("#preview")).toMatch(/- Table: .*problem/i);
});

test("applies what the organisation set, and does not let it be changed", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const panel = await extension.openPanel();
  await expect.poll(() => panel.text("#title")).toBe("INC0010001");
  // Stands in for a real policy, which only an administrator can set. Settings are read again when another window changes them.
  await panel.evaluate(`{
    const policy = {
      presets: [{ table: "incident", name: "RCA", fields: ["state", "caller_id"] }],
      prompts: [{ name: "Company reply", text: "Write a reply" }],
      redaction: { enabled: true, patterns: ["INC#######"], sensitiveFields: [{ table: "incident", fields: ["caller_id"] }] },
    };
    chrome.storage.managed.get = async () => policy;
    document.hasFocus = () => false;
    chrome.storage.local.set({ other: 1 });
  }`);
  await expect.poll(() => panel.text("#preview")).toMatch(/^# Incident \[ID_1\]/);
  expect(await panel.text("#preview")).not.toContain("Abel Tuter");
  expect(await panel.evaluate("document.querySelector('[data-field=caller_id] .mark').disabled")).toBe(true);
  expect(await panel.evaluate("document.querySelector('#redact-policy').textContent")).toContain("INC#######");
  await panel.evaluate("document.hasFocus = () => true");

  const choose = (id: string, text: string) =>
    panel.evaluate(`{ const s = document.querySelector("${id}"); s.value = [...s.options].find((o) => o.text === ${JSON.stringify(text)}).value; s.dispatchEvent(new Event("change")); }`);
  const hidden = (id: string) => panel.evaluate<boolean>(`document.querySelector("${id}").hidden`);
  await choose("#preset", "RCA (organisation)");
  expect(await hidden("#preset-actions")).toBe(true);
  await panel.click('[data-field="state"] input');
  expect([await hidden("#preset-actions"), await hidden("#preset-revert"), await hidden("#preset-update"), await hidden("#preset-delete")]).toEqual([false, false, true, true]);

  await choose("#prompt", "Company reply (organisation)");
  expect(await panel.text("#preview")).toMatch(/^# Task\s+Write a reply/);
  await panel.click("#prompt-edit");
  expect([await hidden("#prompt-save"), await hidden("#prompt-remove"), await hidden("#prompt-save-new")]).toEqual([true, true, false]);
  await panel.click("#prompt-cancel");

  // Finds each place a value was replaced, one after the other.
  const located = () => panel.evaluate<number[]>("[...document.querySelectorAll('#preview mark')].flatMap((mark, i) => (mark.className === 'located' ? [i] : []))");
  const findCaller = `[...document.querySelectorAll("#findings .locate")].find((b) => b.textContent.includes("SENSITIVE")).click()`;
  await panel.evaluate(findCaller);
  const first = await located();
  await panel.evaluate(findCaller);
  const second = await located();
  expect([first.length, second.length]).toEqual([1, 1]);
  expect(second).not.toEqual(first);
  expect(await panel.evaluate("(({ top, bottom }) => top >= 0 && bottom <= innerHeight)(document.querySelector('.located').getBoundingClientRect())")).toBe(true);
  await info.attach("policy", { body: await panel.screenshot(), contentType: "image/png" });
});

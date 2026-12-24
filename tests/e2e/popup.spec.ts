import { expect, test } from "./extension.ts";

const box = (field: string) => `[data-field="${field}"] input`;

test("copies exactly what the preview shows", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  // Capture instead of writing, so running the tests never replaces the developer's own clipboard.
  await popup.evaluate("navigator.clipboard.writeText = async (text) => { window.copied = text; }");
  await popup.click("#copy");
  await expect.poll(() => popup.text("#status")).toBe("Copied to clipboard");
  const copied = await popup.evaluate<string>("window.copied");
  expect(copied).toBe(await popup.evaluate("document.querySelector('#preview').textContent"));
  expect(copied).toContain("# Incident INC0010001");
  expect(copied).toContain("Work notes (internal)");
  expect(copied).not.toMatch(/do not export|hunter2|unsent draft/);
});

test("finds a form that loads late inside the Next Experience shell", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/now/nav/ui/classic/params/target/incident.do`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title"), { timeout: 10_000 }).toBe("INC0010001");
});

test("remembers the selection separately for each table", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  let popup = await extension.openPopup();
  await expect.poll(() => popup.text("#field-count")).toBe("10 of 10 fields");
  await popup.click("#deselect-all");
  await popup.click(box("state"));
  expect(await popup.text("#field-count")).toBe("1 of 10 fields");
  expect(await popup.text("#preview")).not.toContain("Caller");

  await extension.page.goto(`${extension.url}/problem.do`);
  popup = await extension.openPopup();
  await expect.poll(() => popup.text("#field-count")).toBe("1 of 1 fields");

  await extension.page.goto(`${extension.url}/incident.do`);
  popup = await extension.openPopup();
  await expect.poll(() => popup.text("#field-count")).toBe("1 of 10 fields");
  expect(await popup.evaluate(`document.querySelector('${box("state")}').checked`)).toBe(true);

  // Only field names and toggles are stored, never anything from the record.
  const stored = await popup.evaluate<string>("chrome.storage.local.get().then(JSON.stringify)");
  expect(Object.keys(JSON.parse(stored))).toEqual(["table:incident"]);
  expect(stored).not.toMatch(/INC0010001|Abel|In Progress|localhost/);

  await popup.click("#select-all");
  expect(await popup.text("#field-count")).toBe("10 of 10 fields");
});

test("follows changes to the page while open", async ({ extension }) => {
  const { page } = extension;
  await page.goto(`${extension.url}/incident.do`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  await page.evaluate(() => {
    const cards = document.querySelector("#sn_form_inline_stream_entries")!;
    const older = cards.lastElementChild!.cloneNode(true) as Element;
    older.querySelector(".date-calendar")!.textContent = "2026-03-01 09:00:00";
    cards.append(older);
  });
  await expect.poll(() => popup.text("#preview")).toContain("### 1. 2026-03-01 09:00:00");
});

for (const table of ["problem", "change_request", "sc_req_item", "u_facility_ticket"]) {
  test(`reads ${table}`, async ({ extension }) => {
    await extension.page.goto(`${extension.url}/${table}.do`);
    const popup = await extension.openPopup();
    await expect.poll(() => popup.text("#preview")).toContain(`**Table:** ${table}`);
  });
}

test("explains itself when there is nothing to read", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/now/sow/record/incident/1`);
  let popup = await extension.openPopup();
  await expect.poll(() => popup.text("#message-title")).toBe("Workspace isn't supported yet");
  await extension.page.goto(`${extension.url}/incident_list.do`);
  popup = await extension.openPopup();
  await expect.poll(() => popup.text("#message-title")).toBe("No record found on this page");
});

test("keeps the copy button in view when the window is short", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  await info.attach("popup", { body: await popup.screenshot(), contentType: "image/png" });
  // Guards the premise: this window is short enough for Chrome to cut the popup down.
  expect(await popup.evaluate("document.documentElement.scrollHeight > innerHeight")).toBe(true);
  expect(await popup.evaluate("document.querySelector('#copy').getBoundingClientRect().bottom <= innerHeight")).toBe(true);
  expect(await popup.evaluate("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
});

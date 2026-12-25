import { expect, test } from "./extension.ts";

test("moves presets between people as a file", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  expect(await popup.evaluate("document.querySelector('#preset-export').hidden")).toBe(true);
  await popup.click("#deselect-all");
  await popup.click('[data-field="state"] input');
  await popup.click("#preset-create");
  await popup.evaluate("document.querySelector('#preset-name').value = 'Reply'");
  await popup.click("#preset-confirm");
  await expect.poll(() => popup.evaluate("document.querySelector('#preset-export').hidden")).toBe(false);

  // Read what would be saved, rather than saving it.
  await popup.evaluate("URL.createObjectURL = (blob) => { window.file = blob.text(); return '#'; }; HTMLAnchorElement.prototype.click = () => {};");
  await popup.click("#preset-export");
  const file = JSON.parse(await popup.evaluate<string>("window.file"));
  expect(file.presets).toMatchObject([{ table: "incident", name: "Reply", fields: ["state"] }]);
  expect(JSON.stringify(file)).not.toMatch(/INC0010001|In Progress/);

  const importing = async (text: string) => {
    await popup.click("#preset-import");
    await popup.evaluate(`document.querySelector("#preset-import-text").value = ${JSON.stringify(text)}; document.querySelector("#preset-import-form").requestSubmit()`);
    return () => popup.text("#preset-import-status");
  };
  await expect.poll(await importing(JSON.stringify(file))).toBe("You already have these presets.");
  file.presets.push({ ...file.presets[0], name: "RCA" }, { ...file.presets[0], table: "problem" });
  await expect.poll(await importing(JSON.stringify(file))).toBe("Imported 1, and 1 for other tables");
  expect(await popup.evaluate("[...document.querySelector('#preset').options].map((o) => o.text)")).toEqual(["No preset", "RCA", "Reply"]);
  await expect.poll(await importing("nonsense")).toBe("This is not a preset file.");
  await info.attach("import", { body: await popup.screenshot(), contentType: "image/png" });
});

test("lists attachment names, and lets the user leave them out", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/sc_req_item.do`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#preview")).toContain("- error.log (12 KB)");
  expect(await popup.text("#attachments-label")).toBe("Attachment names: 4");
  await popup.click("#include-attachments");
  expect(await popup.text("#preview")).not.toContain("error.log");
});

test("copies and closes from the keyboard, and stays open when pinned", async ({ extension }) => {
  const press = `navigator.clipboard.writeText = async () => {}; document.querySelector("#copy").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }))`;
  await extension.page.goto(`${extension.url}/incident.do`);
  let popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  expect(await popup.evaluate("[innerWidth >= 780, document.body.offsetWidth]")).toEqual([true, 780]);
  expect(await popup.text("#size")).toMatch(/characters, ~[\d,]+ tokens/);
  popup.evaluate(press).catch(() => {});
  await expect.poll(() => extension.isOpen("/popup.html")).toBe(false);

  popup = await extension.openPanel();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  await popup.evaluate(press);
  await expect.poll(() => popup.text("#status")).toBe("Copied to clipboard");
  expect(await extension.isOpen("/panel.html")).toBe(true);
});

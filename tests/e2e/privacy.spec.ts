import { type Extension, expect, type Popup, test } from "./extension.ts";

const preview = (popup: Popup) => popup.preview();
const get = <T = boolean>(popup: Popup, id: string, property: string) => popup.evaluate<T>(`document.querySelector(${JSON.stringify(id)}).${property}`);
async function open(extension: Extension, panel = false): Promise<Popup> {
  await extension.page.goto(`${extension.url}/incident.do`);
  const popup = await (panel ? extension.openPanel() : extension.openPopup());
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  return popup;
}

test("explains Privacy mode and redaction once, and again on request", async ({ extension }, info) => {
  let popup = await open(extension);
  expect(await get(popup, "#intro", "hidden")).toBe(false);
  expect([await get(popup, "#intro-privacy", "checked"), await get(popup, "#intro-redact", "checked")]).toEqual([false, false]);
  await info.attach("intro", { body: await popup.screenshot(), contentType: "image/png" });
  // It blocks nothing, and its switches are the real ones.
  expect(await get(popup, "#copy", "disabled")).toBe(false);
  await popup.click("#intro-redact");
  await popup.click("#intro-privacy");
  expect([await get(popup, "#privacy", "checked"), await get(popup, "#redact", "checked")]).toEqual([true, true]);
  await popup.click("#redact");
  expect(await get(popup, "#intro-redact", "checked")).toBe(false);
  await popup.click("#intro-close");
  expect(await get(popup, "#intro", "hidden")).toBe(true);

  popup = await open(extension);
  expect(await get(popup, "#intro", "hidden")).toBe(true);
  expect(await get(popup, "#privacy", "checked")).toBe(true);
  await popup.click("#intro-open");
  expect(await get(popup, "#intro", "hidden")).toBe(false);
});

test("hides found values everywhere in the popup until each is asked for", async ({ extension }, info) => {
  const popup = await open(extension);
  await popup.click("#intro-close");
  await popup.click("#redact");
  expect(await popup.evaluate("document.body.innerHTML")).not.toContain("abel@example.com");
  expect(await popup.text("#findings")).toContain("Email address ••••••");
  await info.attach("masked", { body: await popup.screenshot(), contentType: "image/png" });

  const reveal = `[...document.querySelectorAll("#findings li")].find((li) => li.textContent.includes("[EMAIL_1]")).querySelector(".reveal")`;
  await popup.evaluate(`{ const b = ${reveal}; b.focus(); b.click(); }`);
  expect(await popup.text("#findings")).toContain("abel@example.com");
  expect(await popup.evaluate(`document.activeElement === ${reveal}`)).toBe(true);
  await popup.evaluate(`${reveal}.click()`);
  expect(await popup.text("#findings")).not.toContain("abel@example.com");

  // Not remembered.
  await popup.click("#reveal-all");
  expect(await popup.text("#findings")).toContain("abel@example.com");
  const again = await open(extension);
  expect(await again.text("#findings")).not.toContain("abel@example.com");
});

test("previews only the redacted lines, but copies everything", async ({ extension }, info) => {
  const popup = await open(extension);
  await popup.click("#intro-close");
  await popup.click("#redact");
  const whole = await preview(popup);
  await popup.click("#only-redacted");
  const part = await preview(popup);
  expect(part.length).toBeLessThan(whole.length);
  expect(part).toContain("[EMAIL_1]");
  expect(await popup.text("#preview-note")).toMatch(/Showing only the \d+ lines? with redactions\. Anything that was missed isn't here\. Copying still takes the whole export/);
  expect(await get<number>(popup, "#preview", "clientHeight")).toBeGreaterThan(100);
  await info.attach("only-redacted", { body: await popup.screenshot(), contentType: "image/png" });

  const withoutTime = (text: string) => text.replace(/Exported: .*/, "");
  await popup.evaluate("navigator.clipboard.writeText = async (text) => { window.copied = text; }");
  await popup.click("#copy");
  await expect.poll(() => popup.text("#status")).toBe("Copied to clipboard");
  expect(withoutTime(await popup.evaluate<string>("window.copied"))).toBe(withoutTime(whole));

  // If copying fails, the preview is what the user is told to copy from, so it must be whole.
  await popup.evaluate("navigator.clipboard.writeText = async () => { throw new Error(); }; document.execCommand = () => false;");
  await popup.click("#copy");
  await expect.poll(() => popup.text("#status")).toContain("Copy failed");
  expect(withoutTime(await preview(popup))).toBe(withoutTime(whole));
  expect(await get(popup, "#only-redacted", "checked")).toBe(false);
});

test("suggests fields to mark, from a list the user can change", async ({ extension }) => {
  const popup = await open(extension);
  await popup.click("#redact");
  const suggested = () => popup.evaluate<string[]>("[...document.querySelectorAll('[data-suggested]')].map((b) => b.dataset.suggested)");
  expect(await suggested()).toContain("caller_id");
  expect(await preview(popup)).toContain("Abel Tuter");
  await popup.click('[data-suggested="caller_id"]');
  expect(await preview(popup)).not.toContain("Abel Tuter");
  expect(await suggested()).not.toContain("caller_id");
  // The list on the left shows placeholders too.
  expect(await popup.text('[data-field="caller_id"]')).toContain("[SENSITIVE_");

  await popup.evaluate(`{ const t = document.querySelector("#redact-suggestions"); t.value = "stat*"; t.dispatchEvent(new Event("input")); }`);
  expect(await suggested()).toEqual(["state"]);
});

test("an organisation can enforce redaction", async ({ extension }, info) => {
  const panel = await open(extension, true);
  await panel.click("#intro-close");
  // Stands in for a real policy, which only an administrator can set.
  const apply = (redaction: object) =>
    panel.evaluate(`{
      chrome.storage.managed.get = async () => ({ redaction: ${JSON.stringify(redaction)} });
      chrome.storage.local.set({ other: Math.random() });
    }`);
  await apply({ enforced: true, suggestedFields: ["state"] });
  await expect.poll(() => get(panel, "#redact-required", "hidden")).toBe(false);
  expect([await get(panel, "#redact", "checked"), await get(panel, "#redact", "disabled"), await get(panel, "#redact-email", "disabled")]).toEqual([true, true, true]);
  expect(await preview(panel)).not.toContain("abel@example.com");
  expect(await panel.evaluate("[...document.querySelectorAll('#findings input')].every((box) => box.disabled)")).toBe(true);
  expect(await panel.evaluate("!!document.querySelector('[data-suggested=state]')")).toBe(true);
  await panel.click("#findings input");
  expect(await preview(panel)).not.toContain("abel@example.com");
  await info.attach("enforced", { body: await panel.screenshot(), contentType: "image/png" });

  await apply({ enforced: true, allowExceptions: true });
  await expect.poll(() => get(panel, "#findings input", "disabled")).toBe(false);
  expect(await get(panel, "#redact", "disabled")).toBe(true);
  const email = `[...document.querySelectorAll("#findings li")].find((li) => li.textContent.includes("Email")).querySelector("input").click()`;
  await panel.evaluate(email);
  expect(await preview(panel)).toContain("abel@example.com");

  // Tightening the policy takes back what was left in, and lifting it gives the user's own choice back.
  await apply({ enforced: true });
  await expect.poll(() => preview(panel)).toMatch(/\[EMAIL_1\]/);
  expect(await preview(panel)).not.toContain("abel@example.com");
  await apply({});
  await expect.poll(() => get(panel, "#redact", "checked")).toBe(false);
  expect(await get(panel, "#redact", "disabled")).toBe(false);
});

test("masks the heading along with the field it comes from", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  await popup.click("#redact");
  expect(await popup.text("#title")).toBe("INC0010001"); // Nothing says it is sensitive.
  await popup.evaluate(`{ const el = document.querySelector("#redact-patterns"); el.value = "INC#######"; el.dispatchEvent(new Event("input")); el.dispatchEvent(new Event("change")); }`);
  await expect.poll(() => popup.text("#title")).toBe("[ID_1]");
  await info.attach("heading", { body: await popup.screenshot(), contentType: "image/png" });
  await popup.click("#redact");
  expect(await popup.text("#title")).toBe("INC0010001");
  await popup.click("#redact");
  await popup.evaluate(`{ const el = document.querySelector("#redact-patterns"); el.value = ""; el.dispatchEvent(new Event("input")); el.dispatchEvent(new Event("change")); }`);
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  await popup.click('[data-field="number"] .mark');
  expect(await popup.text("#title")).toBe("[SENSITIVE_1]");
});

test("the preview is collapsed until the user, or something that needs it, opens it", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toBe("INC0010001");
  const isShown = () => popup.evaluate<boolean>("document.querySelector('#preview').checkVisibility()");
  const toggle = () => popup.click("#preview-toggle");
  /** Without opening it, unlike `popup.preview`. */
  const written = () => get<string>(popup, "#preview", "textContent");
  expect([await isShown(), await written()]).toEqual([false, ""]);
  // What it holds is said all the same, and what to check comes first.
  expect(await popup.text("#summary-counts")).toBe("9 fields · 1 customer-facing comment · 1 internal work note · 1 field change");
  expect(await popup.text("#summary-checks li:nth-child(1)")).toContain("Redaction is off");
  expect(await popup.text("#summary-checks li:nth-child(2)")).toContain("Internal work notes included");
  expect(await popup.evaluate("['#summary', '#copy', '[data-chat=claude]'].every((el) => document.querySelector(el).checkVisibility())")).toBe(true);
  await info.attach("collapsed", { body: await popup.screenshot(), contentType: "image/png" });
  // Copies the whole export all the same.
  await popup.evaluate("navigator.clipboard.writeText = async (text) => void (window.copied = text)");
  await popup.click("#copy");
  await expect.poll(() => popup.evaluate("window.copied")).toContain("INC0010001");
  expect(await written()).toBe("");
  await toggle();
  expect(await written()).toBe(await popup.evaluate("window.copied"));
  expect([await isShown(), await popup.evaluate("document.querySelector('#preview-toggle').ariaExpanded")]).toEqual([true, "true"]);
  // In reach, even with the note about privacy open in a short window.
  for (const id of ["redact", "preview"]) {
    expect(await popup.evaluate(`{ const el = document.querySelector("#${id}"); el.scrollIntoView({ block: "nearest" }); const { left, top, width, height } = el.getBoundingClientRect(); el.contains(document.elementFromPoint(left + width / 2, top + Math.min(height, 40) / 2)); }`)).toBe(true);
  }
  await info.attach("expanded", { body: await popup.screenshot(), contentType: "image/png" });
  await toggle();
  expect([await isShown(), await written()]).toEqual([false, ""]);

  await popup.click("#redact");
  await info.attach("collapsed-redacting", { body: await popup.screenshot(), contentType: "image/png" });
  await popup.click("#findings .locate");
  expect(await isShown()).toBe(true);
  expect(await popup.evaluate("document.querySelectorAll('#preview .located').length")).toBe(1);
  await toggle();
  await popup.click("#only-redacted");
  expect(await isShown()).toBe(true);
  await toggle();
  // The text has to be there to be copied by hand.
  await popup.evaluate("navigator.clipboard.writeText = async () => { throw new Error('no'); }");
  await popup.click("#copy");
  await expect.poll(isShown).toBe(true);
});

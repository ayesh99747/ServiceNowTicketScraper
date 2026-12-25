import { card, form, stream, text } from "../fixtures/pages.ts";
import { type Extension, expect, type Popup, test } from "./extension.ts";

const DAY = 86_400_000;
const stamp = (daysAgo: number) => {
  const date = new Date(Date.now() - daysAgo * DAY);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace("T", " ");
};
const FILE = `<a href="/sys_attachment.do?sys_id=${"a".repeat(32)}">trace.log</a>`;
/** Newest first, as on the page. */
const cards = (extra = "") =>
  extra +
  card({ author: "System", label: "Work notes", time: stamp(1), body: "Disk at 97%" }) +
  card({ author: "Beth Anglin", label: "Work notes", time: stamp(2), body: "Restarted the vpn" }) +
  card({ author: "Abel Tuter", time: stamp(3), body: "Still failing", extra: FILE }) +
  card({ author: "System", label: "Work notes", time: stamp(4), body: "Disk at 95%" }) +
  card({ author: "Beth Anglin", label: "Field changes", time: stamp(20), changes: [["Assigned to", "Beth Anglin"]] }) +
  card({ author: "Abel Tuter", time: stamp(40), body: "It is broken" });
const page = (body = cards(), number = "INC7") =>
  form("incident", "Incident", number, text("incident.number", "Number", number) + text("incident.caller_id", "Caller", "Abel Tuter") + stream(body));

async function open(extension: Extension): Promise<Popup> {
  const popup = await extension.openPopup();
  await expect.poll(() => popup.text("#title")).toMatch(/^INC/);
  return popup;
}
async function serve(extension: Extension) {
  extension.sites[new URL(extension.url).host] = (path) => (path === "/other.do" ? page(cards(), "INC8") : page());
  await extension.page.goto(`${extension.url}/long.do`);
}
const set = (popup: Popup, id: string, value: string, type = "change") =>
  popup.evaluate(`{ const el = document.querySelector("${id}"); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event("${type}")); }`);
const summary = (popup: Popup) => popup.text("#activity-summary");
const preview = (popup: Popup) => popup.evaluate<string>("document.querySelector('#preview').textContent");

test("narrows down what is exported, and says so", async ({ extension }, info) => {
  await serve(extension);
  const popup = await open(extension);
  expect(await summary(popup)).toBe("6 of 6 entries selected");
  // Out of the way until wanted, but never without saying that something is narrowed down.
  expect(await popup.evaluate("document.querySelector('#activity-since').checkVisibility()")).toBe(false);
  expect(await popup.text("#activity-narrow-label")).toBe("Filter activity");
  await set(popup, "#activity-since", "30d");
  expect(await popup.text("#activity-narrow-label")).toBe("Filter activity (1 active)");
  expect(await summary(popup)).toBe("5 of 6 entries selected");
  await popup.click("#hide-repeats");
  expect(await preview(popup)).not.toContain("Disk at 95%");
  await popup.click("#activity-narrow-label");
  expect(await popup.text("#hide-automated-label")).toBe("Exclude automated entries: 2");
  await popup.click("#hide-automated");
  expect(await summary(popup)).toBe("3 of 6 entries selected");
  expect(await preview(popup)).toContain("- Activity included: 3 of 6 (3 left out by choice)\n- Activity filter: Last 30 days, Without automated entries, Only the latest of repeated entries\n");
  expect(await popup.text("#size")).toContain("3 activity entries");
  await popup.click("#activity-narrow-label");
  expect(await popup.text("#activity-narrow-label")).toBe("Filter activity (3 active)");
  await popup.evaluate("document.querySelector('#activity').scrollIntoView()");
  await info.attach("activity-closed", { body: await popup.screenshot(), contentType: "image/png" });
  await popup.click("#activity-narrow-label");
  await info.attach("activity", { body: await popup.screenshot(), contentType: "image/png" });

  await popup.click("#only-with-files");
  expect(await summary(popup)).toBe("1 of 6 entries selected");
  await popup.click("#only-with-files");
  await set(popup, "#activity-since", "customer");
  expect(await summary(popup)).toBe("2 of 6 entries selected");
  await set(popup, "#activity-since", "reassigned");
  expect(await summary(popup)).toBe("3 of 6 entries selected");
});

test("remembers filters for the table, but nothing that comes from the record", async ({ extension }) => {
  await serve(extension);
  let popup = await open(extension);
  await set(popup, "#activity-limit", "5");
  await popup.evaluate(`{ const el = document.querySelector("#activity-author"); el.selectedIndex = [...el.options].findIndex((o) => o.text === "Beth Anglin"); el.dispatchEvent(new Event("change")); }`);
  await popup.click("#activity-narrow-label");
  await popup.evaluate("document.querySelector('#activity-keywords').focus()");
  await set(popup, "#activity-keywords", "vpn", "input");
  expect(await popup.evaluate("document.activeElement.id")).toBe("activity-keywords");
  expect(await summary(popup)).toBe("1 of 6 entries selected");
  await popup.evaluate("document.querySelector('#activity-picker').open = true");
  await expect.poll(() => popup.evaluate("document.querySelectorAll('[data-entry]').length")).toBe(6);
  await popup.click('[data-entry="0"] input');
  expect(await summary(popup)).toBe("2 of 6 entries selected");
  const stored = await popup.evaluate<string>("Promise.all([chrome.storage.local.get(), chrome.storage.session.get()]).then(JSON.stringify)");
  expect(stored).toContain('"limit":5');
  expect(stored).not.toMatch(/Beth|vpn|broken|INC7/);

  await extension.page.goto(`${extension.url}/other.do`);
  popup = await open(extension);
  expect(await popup.evaluate("['limit', 'keywords'].map((id) => document.querySelector('#activity-' + id).value)")).toEqual(["5", ""]);
  expect(await summary(popup)).toBe("5 of 6 entries selected");
});

test("keeps single choices when the page changes, and undoes them", async ({ extension }, info) => {
  await serve(extension);
  const popup = await open(extension);
  await popup.evaluate("document.querySelector('#activity-picker').open = true");
  await expect.poll(() => popup.evaluate("document.querySelectorAll('[data-entry]').length")).toBe(6);
  expect(await popup.text("[data-entry]")).toContain("Disk at 97%"); // Newest first.
  await popup.click('[data-entry="4"] input');
  await popup.evaluate("document.querySelector('#activity-picker').scrollIntoView()");
  await info.attach("activity-picker", { body: await popup.screenshot(), contentType: "image/png" });
  await extension.page.evaluate((html) => document.querySelector("#sn_form_inline_stream_entries")!.insertAdjacentHTML("afterbegin", html), card({ author: "Fred", time: stamp(0), body: "Just in" }));
  await expect.poll(() => summary(popup)).toBe("6 of 7 entries selected");
  expect(await preview(popup)).toContain("Just in");
  expect(await preview(popup)).not.toContain("Restarted the vpn");
  await popup.click("#activity-unpick");
  expect(await summary(popup)).toBe("7 of 7 entries selected");
  expect(await popup.evaluate("[...document.querySelectorAll('[data-entry] input')].every((box) => box.checked)")).toBe(true);
});

test("filters by the real names and words while redaction hides them", async ({ extension }) => {
  await serve(extension);
  extension.sites[new URL(extension.url).host] = () => page(card({ time: stamp(1), body: "Write to abel@example.com" }) + card({ time: stamp(2), body: "Nothing" }));
  await extension.page.reload();
  const popup = await open(extension);
  await popup.click("#redact");
  await set(popup, "#activity-keywords", "abel@example", "input");
  expect(await summary(popup)).toBe("1 of 2 entries selected");
  expect(await preview(popup)).toContain("Write to [EMAIL_1]");
  expect(await preview(popup)).not.toContain("abel@example");
});

test("fits a narrow panel, and stays quick with a long history", async ({ extension }, info) => {
  await serve(extension);
  extension.sites[new URL(extension.url).host] = () => page(Array.from({ length: 600 }, (_, i) => card({ author: `Person ${i % 30}`, time: stamp(i / 10), body: `Note ${i}` })).join(""));
  await extension.page.reload();
  const panel = await extension.openPanel();
  await expect.poll(() => summary(panel)).toBe("600 of 600 entries selected");
  await panel.evaluate("document.querySelector('#activity-picker').open = true");
  await expect.poll(() => panel.evaluate("document.querySelectorAll('[data-entry]').length")).toBe(600);
  const took = await panel.evaluate<number>(`{ const start = performance.now(); const el = document.querySelector("#activity-limit"); el.value = "20"; el.dispatchEvent(new Event("change")); performance.now() - start; }`);
  info.annotations.push({ type: "took", description: `${Math.round(took)} ms` });
  expect(took).toBeLessThan(1000);
  expect(await summary(panel)).toBe("20 of 600 entries selected");
  await panel.evaluate("document.querySelector('#activity').scrollIntoView()");
  expect(await panel.evaluate("document.querySelector('#choices').scrollWidth <= document.querySelector('#choices').clientWidth")).toBe(true);
  await info.attach("activity-panel", { body: await panel.screenshot(), contentType: "image/png" });
});

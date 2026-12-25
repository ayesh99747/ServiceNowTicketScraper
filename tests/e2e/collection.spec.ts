import { type Extension, expect, type Popup, test } from "./extension.ts";

test.use({ chats: "local" });

const hidden = (popup: Popup, selector: string) => popup.evaluate<boolean>(`!document.querySelector(${JSON.stringify(selector)}).checkVisibility()`);
const preview = (popup: Popup) => popup.preview();
const shows = (popup: Popup, title: string) => expect.poll(() => popup.text("#title")).toBe(title);
async function visit(extension: Extension, path: string, title: string): Promise<Popup> {
  await extension.page.goto(`${extension.url}${path}`);
  const popup = await extension.openPopup();
  await shows(popup, title);
  await popup.evaluate("navigator.clipboard.writeText = async (text) => void (window.copied = text)");
  return popup;
}
async function add(popup: Popup, count: number): Promise<void> {
  await popup.click("#collect");
  await expect.poll(() => popup.text("header.record-only .open-collection")).toBe(`Collection (${count})`);
}
const open = async (popup: Popup) => {
  await popup.click("header.record-only .open-collection");
  await expect.poll(() => hidden(popup, "#collection-list")).toBe(false);
};
test("collects records the user opens, to compare and export together", async ({ extension }, info) => {
  let popup = await visit(extension, "/incident.do", "INC0010001");
  expect(await hidden(popup, "header.record-only .open-collection")).toBe(true);
  await add(popup, 1);
  expect(await popup.text("#status")).toBe("Added to the collection");
  expect(await popup.text("#collect")).toBe("Update in collection");
  await add(popup, 1);
  popup = await visit(extension, "/problem.do", "PRB001");
  expect(await popup.text("#collect")).toBe("Add to collection");
  await add(popup, 2);
  popup = await visit(extension, "/change_request.do", "CHG001");
  await add(popup, 3);
  // Nothing of it is saved to disk.
  expect(await popup.evaluate("chrome.storage.local.get().then(JSON.stringify)")).not.toMatch(/INC0010001|PRB001|Abel/);

  await open(popup);
  expect(await popup.evaluate("[...document.querySelectorAll('#collection-list b')].map((el) => el.textContent)")).toEqual(["INC0010001", "PRB001", "CHG001"]);
  expect(await popup.text("#collection-total")).toMatch(/^3 records, ~[\d,]+ tokens together$/);
  expect(await popup.text("#field-count")).toBe("3 of 3 records");
  for (const selector of [".choices", ".redaction", "#title", "#collect"]) expect(await hidden(popup, selector)).toBe(true);
  expect(await preview(popup)).toMatch(/# Record 1 of 3: Incident INC0010001\n[^]*# Record 2 of 3: Problem PRB001\n[^]*# Record 3 of 3: Change Request CHG001\n/);
  await info.attach("collection", { body: await popup.screenshot(), contentType: "image/png" });
  await popup.click("#copy");
  await expect.poll(() => popup.text("#status")).toBe("Copied to clipboard");
  expect(await popup.evaluate("window.copied")).toBe(await preview(popup));

  await popup.click("#collection-compare");
  for (const selector of ["#preview", "#copy", "#chats", "#format"]) expect(await hidden(popup, selector)).toBe(true);
  expect(await popup.text("#comparison")).toMatch(/^These records have no fields in common\. \d+ fields/); // But for the number, which says nothing.

  // What is unticked is remembered, and comparing takes two.
  await popup.click("#collection-list li:nth-child(2) input");
  await expect.poll(() => popup.text("#collection-total")).toMatch(/^2 records/);
  await popup.click("#collection-list li:nth-child(3) input");
  await expect.poll(() => popup.text("#comparison")).toBe("Select at least two records to compare.");
  await popup.click("#collection-close");
  expect(await popup.text("#title")).toBe("CHG001");
  expect(await preview(popup)).toContain("# Change Request CHG001");
  // Copying them together was not an export of this record alone.
  expect(await hidden(popup, "#scope-row")).toBe(true);
  popup = await extension.openPopup();
  await shows(popup, "CHG001");
  await expect.poll(() => popup.text("header.record-only .open-collection")).toBe("Collection (3)");
  await open(popup);
  expect(await popup.text("#field-count")).toBe("1 of 3 records");
  await popup.click("#collection-list li:nth-child(1) input");
  await expect.poll(() => popup.text("#collection-total")).toBe("Nothing selected");
  expect(await popup.evaluate("document.querySelector('#copy').disabled")).toBe(true);
  expect([await hidden(popup, "#chats"), await hidden(popup, "#copy-reason")]).toEqual([true, true]);

  await popup.click("#collection-list li:nth-child(1) button");
  await expect.poll(() => popup.text("#field-count")).toBe("0 of 2 records");
  await popup.click("#collection-clear");
  expect(await popup.text("#collection-clear")).toBe("Confirm: remove all");
  await popup.click("#collection-clear");
  await expect.poll(() => popup.text("#title")).toBe("CHG001");
  expect(await hidden(popup, "header.record-only .open-collection")).toBe(true);
  expect(await popup.evaluate("chrome.storage.session.get().then((all) => Object.keys(all).filter((key) => key.startsWith('collection:')))")).toEqual([]);
});

test("shows what similar records have in common", async ({ extension }, info) => {
  await add(await visit(extension, "/incident.do", "INC0010001"), 1);
  for (const [i, caller] of [[2, "Beth Anglin"], [3, "Abel Tuter"]] as const) {
    await extension.page.goto(`${extension.url}/incident.do`);
    await extension.page.evaluate(({ number, name }) => {
      const set = (id: string, value: string) => ((document.getElementById(id) as HTMLInputElement).value = value);
      set("sys_uniqueValue", number.slice(-1).repeat(32));
      for (const id of ["sys_displayValue", "incident.number", "sys_readonly.incident.number"]) set(id, number);
      set("sys_display.incident.caller_id", name);
    }, { number: `INC001000${i}`, name: caller });
    const popup = await extension.openPopup();
    await shows(popup, `INC001000${i}`);
    await add(popup, i);
    if (i < 3) continue;
    await open(popup);
    await popup.click("#collection-compare");
    expect(await popup.evaluate("[...document.querySelectorAll('#comparison thead th')].map((el) => el.textContent)")).toEqual(["Field", "INC0010001 Incident", "INC0010002 Incident", "INC0010003 Incident"]);
    expect(await popup.evaluate("[...document.querySelectorAll('#comparison .group')].map((el) => el.textContent.replace(/ \\(.*/, ''))")).toEqual(["The same in every record", "Shared by some"]);
    expect(await popup.evaluate("[...document.querySelectorAll('#comparison tbody:last-of-type tr:last-child > *')].map((el) => `${el.textContent}${el.className ? '*' : ''}`)")).toEqual(["Caller", "Abel Tuter*", "Beth Anglin", "Abel Tuter*"]);
    await info.attach("comparison", { body: await popup.screenshot(), contentType: "image/png" });
  }
});

test("each instance has its own, and it stays open while the page changes", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const panel = await extension.openPanel();
  await shows(panel, "INC0010001");
  await add(panel, 1);
  await extension.page.goto(`${extension.url}/problem.do`);
  await shows(panel, "PRB001");
  await add(panel, 2);
  await open(panel);
  await info.attach("collection-panel", { body: await panel.screenshot(), contentType: "image/png" });
  // To a list, which has no record, and to another record.
  await extension.page.goto(`${extension.url}/incident_list.do`);
  await expect.poll(() => panel.evaluate("document.querySelector('#message-title').textContent")).toBe("No record found on this page");
  expect(await panel.text("#field-count")).toBe("2 of 2 records");
  expect(await preview(panel)).toContain("Record 2 of 2: Problem PRB001");
  await panel.click("#collection-close");
  expect(await hidden(panel, "#message .open-collection")).toBe(false);
  await panel.click("#message .open-collection");
  await expect.poll(() => panel.text("#field-count")).toBe("2 of 2 records");
  // To another instance.
  await extension.page.goto(`${extension.url.replace("localhost", "dev.localhost")}/incident.do`);
  await extension.clickIcon();
  await shows(panel, "INC0010001");
  expect(await hidden(panel, "#collection-list")).toBe(true);
  expect(await hidden(panel, "header.record-only .open-collection")).toBe(true);
  expect(await panel.text("#collect")).toBe("Add to collection");
});

test("goes to a chat as one, and is asked about as one", async ({ extension }, info) => {
  extension.sites["claude.ai"] = () => `<!doctype html><div contenteditable="true" class="ProseMirror" style="width:500px;min-height:40px"></div><script>
    document.querySelector("div").addEventListener("paste", (event) => { event.preventDefault(); event.currentTarget.append(event.clipboardData.getData("text/plain")); });</script>`;
  await add(await visit(extension, "/incident.do", "INC0010001"), 1);
  const popup = await visit(extension, "/problem.do", "PRB001");
  await add(popup, 2);
  await open(popup);
  await popup.click("#chats-confirm");
  await popup.click("[data-chat=claude]");
  await expect.poll(() => popup.text("#review-record")).toBe("2 records: Incident INC0010001, Problem PRB001");
  expect(await popup.text("#review-checks")).toContain("Internal work notes included, in 1 of 2 records");
  await info.attach("collection-review", { body: await popup.screenshot(), contentType: "image/png" });
  const opened = extension.context.waitForEvent("page");
  await popup.click("#review-agree");
  const chat = (await opened).locator(".ProseMirror");
  await expect(chat).toContainText("Record 1 of 2: Incident INC0010001");
  await expect(chat).toContainText("Record 2 of 2: Problem PRB001");
});

test("the organisation's rules hold for every record in it", async ({ extension }, info) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const panel = await extension.openPanel();
  await shows(panel, "INC0010001");
  await add(panel, 1);
  await extension.page.goto(`${extension.url}/problem.do`);
  await shows(panel, "PRB001");
  await add(panel, 2);
  await open(panel);
  // As in ai-policy.spec.ts, this stands in for a real policy.
  let marks = 0;
  const apply = async (policy: object) => {
    const mark = `Mark ${++marks}`;
    await panel.evaluate(`{ const policy = ${JSON.stringify({ ...policy, prompts: [{ name: mark, text: "x" }] })}; chrome.storage.managed.get = async (name) => policy; chrome.storage.local.set({ other: Math.random() }); }`);
    await expect.poll(() => panel.evaluate(`[...document.querySelector("#prompt").options].some((o) => o.text.includes("${mark}"))`)).toBe(true);
  };
  const reason = () => panel.evaluate("document.querySelector('#chats-reason').hidden ? '' : document.querySelector('#chats-reason-text').textContent");

  // The record on screen is a problem, which is allowed. The other one is not.
  await apply({ aiProviders: { blockedTables: ["incident"] }, copy: { blockedTables: ["incident"] } });
  await expect.poll(reason).toBe("Your organisation does not allow some of these records to be opened in an AI chat.");
  expect(await panel.evaluate("document.querySelector('#copy').disabled")).toBe(true);
  expect(await panel.text("#copy-reason")).toBe("Your organisation does not allow some of these records to be copied.");
  await panel.click("#collection-list li:nth-child(1) input");
  await expect.poll(reason).toBe("");
  expect(await panel.evaluate("document.querySelector('#copy').disabled")).toBe(false);
  await panel.click("#collection-list li:nth-child(1) input");
  await expect.poll(() => panel.text("#field-count")).toBe("2 of 2 records");

  await apply({ aiProviders: { requireRedaction: true } });
  await expect.poll(reason).toContain("Your organisation requires redaction of everything it looks for in every record.");
  expect([await panel.evaluate("document.querySelector('[data-chat=claude]').disabled"), await hidden(panel, "#chats-turn-on")]).toEqual([true, true]);

  await apply({ redaction: { enforced: true } });
  await expect.poll(() => panel.text("#collection-total")).toBe("Nothing selected");
  expect(await panel.text("#collection-list")).toContain("Your organisation's redaction rules have changed.");
  expect(await preview(panel)).toBe("");
  expect(await panel.evaluate("document.querySelector('#copy').disabled && document.querySelector('#collection-list input').disabled")).toBe(true);
  await info.attach("collection-rules", { body: await panel.screenshot(), contentType: "image/png" });
  // Adding it again puts it right.
  await panel.click("#collection-close");
  await panel.click("#collect");
  await expect.poll(() => panel.text("#status")).toBe("Added to the collection");
  await open(panel);
  expect(await panel.text("#field-count")).toBe("1 of 2 records");
  expect(await preview(panel)).toContain("Redaction: On for every record");
});

test("says beforehand when a record can only be compared", async ({ extension }) => {
  await extension.page.goto(`${extension.url}/incident.do`);
  const panel = await extension.openPanel();
  await shows(panel, "INC0010001");
  const title = () => panel.evaluate<string>("document.querySelector('#collect').title");
  const apply = (policy: object) => panel.evaluate(`{ chrome.storage.managed.get = async () => (${JSON.stringify(policy)}); chrome.storage.local.set({ other: Math.random() }); }`);
  const copy = { blockedTables: ["inc*"] };
  expect(await title()).toContain("compare or export");
  // Either way out is enough.
  await apply({ copy });
  await expect.poll(() => panel.evaluate("document.querySelector('#copy').disabled")).toBe(true);
  expect(await title()).toContain("compare or export");
  for (const aiProviders of [{ blockedTables: ["incident"] }, { allowed: [] }]) {
    await apply({ copy, aiProviders });
    await expect.poll(title).toContain("to compare with others only. Your organisation does not allow");
    await panel.click("#collect");
    await expect.poll(() => panel.text("#status")).toBe("Added to the collection, to compare only");
    await apply({});
    await expect.poll(title).toContain("compare or export");
  }
});

test.describe("while a record is being added", () => {
  /** Clicks the button, and holds back the organisation's rules that it waits for. */
  async function addSlowly(extension: Extension) {
    await extension.page.goto(`${extension.url}/incident.do`);
    const panel = await extension.openPanel();
    await shows(panel, "INC0010001");
    await panel.evaluate(`{
      window.policy = {};
      chrome.storage.managed.get = async (name) => {
        if (name === "redaction" && !window.release) await new Promise((done) => (window.release = done));
        return window.policy;
      };
    }`);
    await panel.click("#collect");
    await expect.poll(() => panel.evaluate("!!window.release")).toBe(true);
    return panel;
  }
  const stored = (panel: Popup) => panel.evaluate<Record<string, string[]>>("chrome.storage.session.get().then((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key.startsWith('collection:')).map(([key, { records }]) => [key, records.map(({ doc }) => doc.identifier)])))");

  test("going to another instance does not take it along", async ({ extension }) => {
    const panel = await addSlowly(extension);
    await extension.page.goto(`${extension.url.replace("localhost", "dev.localhost")}/problem.do`);
    await extension.clickIcon();
    await shows(panel, "PRB001");
    await panel.evaluate("window.release()");
    await expect.poll(() => stored(panel)).toEqual({ "collection:localhost": ["INC0010001"] });
    expect(await hidden(panel, "header.record-only .open-collection")).toBe(true);
    expect(await panel.text("#status")).toBe("");
  });

  test("a change of the redaction rules keeps it out", async ({ extension }) => {
    const panel = await addSlowly(extension);
    await panel.evaluate("{ window.policy = { redaction: { enforced: true } }; window.release(); }");
    await expect.poll(() => panel.text("#status")).toContain("Not added: your organisation's redaction rules have just changed.");
    expect(await stored(panel)).toEqual({});
    // The panel hears of it, and then it can be added.
    await panel.evaluate("chrome.storage.local.set({ other: 1 })");
    await expect.poll(() => panel.evaluate("document.querySelector('#redact').checked")).toBe(true);
    await add(panel, 1);
    await open(panel);
    expect(await panel.preview()).toContain("Redaction: On for every record");
  });
});

test("can be put in order, described and brought up to date", async ({ extension }, info) => {
  await add(await visit(extension, "/incident.do", "INC0010001"), 1);
  await extension.page.goto(`${extension.url}/problem.do`);
  const panel = await extension.openPanel();
  await shows(panel, "PRB001");
  await panel.evaluate("navigator.clipboard.writeText = async (text) => void (window.copied = text)");
  await add(panel, 2);
  await open(panel);
  const names = () => panel.evaluate<string[]>("[...document.querySelectorAll('#collection-list b')].map((el) => el.textContent)");
  const press = (i: number, act: string) => panel.evaluate(`{ const b = document.querySelector("#collection-list li:nth-child(${i}) [data-act=${act}]"); b.focus(); b.click(); }`);
  await press(2, "up");
  await expect.poll(names).toEqual(["PRB001", "INC0010001"]);
  // Goes on with the same record, whose button up has nowhere left to go.
  expect(await panel.evaluate("document.activeElement.ariaLabel")).toBe("Move PRB001 down");
  await press(1, "primary");
  await expect.poll(() => panel.text("#collection-list li:nth-child(1)")).toContain("primary");
  // What was typed counts at once.
  await panel.evaluate(`{ const el = document.querySelector("#collection-about"); el.value = "One caused the other"; el.dispatchEvent(new Event("input")); document.querySelector("#copy").click(); }`);
  await expect.poll(() => panel.evaluate("window.copied")).toContain("- Relationship: One caused the other (in the words of the user");
  expect(await panel.evaluate("window.copied")).toMatch(/- Primary record: Record 1, [^]*# Record 1 of 2: Problem PRB001/);
  expect(await panel.text("#collection-space")).toBe("1% of the room for this collection is used.");

  expect(await panel.evaluate("!!document.querySelector('[data-act=refresh]')")).toBe(false);
  await extension.page.evaluate(() => {
    const el = document.querySelector<HTMLInputElement>("input[id='problem.short_description'], input[id^='problem.']:not([type=hidden])")!;
    el.value = "Changed since";
    el.setAttribute("value", "Changed since");
  });
  await expect.poll(() => panel.text("#collection-list li:nth-child(1)")).toContain("The page has changed since.");
  await info.attach("collection-tools", { body: await panel.screenshot(), contentType: "image/png" });
  await press(1, "refresh");
  await expect.poll(() => panel.evaluate("!!document.querySelector('[data-act=refresh]')")).toBe(false);
  expect(await panel.preview()).toContain("Changed since");
  expect(await names()).toEqual(["PRB001", "INC0010001"]);

  // All of it is kept.
  await panel.click("#collection-close");
  await open(panel);
  expect(await panel.evaluate("document.querySelector('#collection-about').value")).toBe("One caused the other");
});

test("becomes one timeline", async ({ extension }, info) => {
  await add(await visit(extension, "/incident.do", "INC0010001"), 1);
  const popup = await visit(extension, "/problem.do", "PRB001");
  await add(popup, 2);
  await open(popup);
  await popup.evaluate(`{ const el = document.querySelector("#format"); el.value = "timeline"; el.dispatchEvent(new Event("change")); }`);
  const text = await preview(popup);
  expect(text).toMatch(/^# Timeline of collected records\n/);
  expect(text).toContain("- Relationship: Collected one by one");
  expect(text).toMatch(/· Record 1 of 2: Incident INC0010001/);
  expect(text.match(/BEGIN RECORD CONTENT/g)).toHaveLength(1);
  await info.attach("timeline-collection", { body: await popup.screenshot(), contentType: "image/png" });
});

test("what is typed is never replaced by what was typed before it", async ({ extension }) => {
  await add(await visit(extension, "/incident.do", "INC0010001"), 1);
  const popup = await visit(extension, "/problem.do", "PRB001");
  await add(popup, 2);
  await open(popup);
  // Saving takes a while for a large collection.
  const used = await popup.evaluate<{ wrong: string[]; saves: number }>(`(async () => {
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const set = chrome.storage.session.set.bind(chrome.storage.session);
    let saves = 0;
    chrome.storage.session.set = async (items) => { saves++; await wait(100); await set(items); };
    const about = document.querySelector("#collection-about");
    const text = "All caused by it";
    const wrong = [];
    for (let i = 1; i <= text.length; i++) {
      about.value = text.slice(0, i);
      about.dispatchEvent(new Event("input"));
      await wait(30);
      document.querySelector("#copy").click();
      await wait(0);
      if (!window.copied.includes("Relationship: " + text.slice(0, i).trim() + " (in the words")) wrong.push(text.slice(0, i));
    }
    document.querySelector("#chats-confirm").click();
    about.value = text + ".";
    about.dispatchEvent(new Event("input"));
    document.querySelector("[data-chat=claude]").click();
    await wait(800);
    return { wrong, saves };
  })()`);
  expect(used.wrong).toEqual([]);
  expect(used.saves).toBeLessThan(12);
  // Nor does saving it take away what the user is asked meanwhile.
  expect(await popup.evaluate("document.querySelector('#review').open")).toBe(true);
  expect(await popup.evaluate("chrome.storage.session.get().then(JSON.stringify)")).toContain('"relationship":"All caused by it."');
});

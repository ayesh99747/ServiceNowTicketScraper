import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { test as base, chromium, type BrowserContext, type CDPSession } from "@playwright/test";
import { pages } from "../fixtures/pages.ts";

/**
 * Drives the popup opened by the real toolbar action, so the tests rely on the same `activeTab`
 * grant a user gives. Playwright does not expose that popup as a page, hence the raw protocol.
 */
export class Popup {
  #browser: CDPSession;
  #session: string;
  #nextId = 1;
  constructor(browser: CDPSession, session: string) {
    this.#browser = browser;
    this.#session = session;
  }

  #send(method: string, params: object): Promise<any> {
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const listener = ({ sessionId, message }: { sessionId: string; message: string }) => {
        const reply = JSON.parse(message);
        if (sessionId !== this.#session || reply.id !== id) return;
        this.#browser.off("Target.receivedMessageFromTarget", listener);
        if (reply.error) reject(new Error(reply.error.message));
        else resolve(reply.result);
      };
      this.#browser.on("Target.receivedMessageFromTarget", listener);
      this.#browser
        .send("Target.sendMessageToTarget", { sessionId: this.#session, message: JSON.stringify({ id, method, params }) })
        .catch(reject);
    });
  }

  async evaluate<T>(expression: string): Promise<T> {
    const { result, exceptionDetails } = await this.#send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  text = (selector: string) => this.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).innerText`);
  click = (selector: string) => this.evaluate<void>(`document.querySelector(${JSON.stringify(selector)}).click()`);
  async screenshot(): Promise<Buffer> {
    return Buffer.from((await this.#send("Page.captureScreenshot", { format: "png" })).data, "base64");
  }
}

export class Extension {
  readonly context: BrowserContext;
  readonly url: string;
  #browser: CDPSession;
  constructor(context: BrowserContext, browser: CDPSession, url: string) {
    this.context = context;
    this.#browser = browser;
    this.url = url;
  }

  get page() {
    return this.context.pages()[0]!;
  }

  async #targets(page: string) {
    return (await this.#browser.send("Target.getTargets")).targetInfos.filter((t) => t.url.endsWith(page));
  }

  /** Clicks the toolbar icon on the tab at `path`, or on the first tab from the test server. */
  async clickIcon(path = ""): Promise<void> {
    const { extensions } = await this.#browser.send("Extensions.getExtensions");
    const { targetInfos } = await this.#browser.send("Target.getTargets", { filter: [{ type: "tab" }] });
    const tab = targetInfos.find((t) => t.url.startsWith(this.url + path))!;
    await this.#browser.send("Extensions.triggerAction", { id: extensions[0]!.id, targetId: tab.targetId });
  }

  async #attach(page: string): Promise<Popup> {
    for (;;) {
      const target = (await this.#targets(page))[0];
      if (target) {
        const { sessionId } = await this.#browser.send("Target.attachToTarget", { targetId: target.targetId, flatten: false });
        const popup = new Popup(this.#browser, sessionId);
        while (!(await popup.evaluate("location.href !== 'about:blank' && document.readyState === 'complete'"))) {
          await new Promise((done) => setTimeout(done, 20));
        }
        return popup;
      }
      await new Promise((done) => setTimeout(done, 50));
    }
  }

  isOpen = async (page: "/popup.html" | "/panel.html") => (await this.#targets(page)).length > 0;

  async openPopup(): Promise<Popup> {
    // An open popup would only be toggled shut.
    for (const { targetId } of await this.#targets("/popup.html")) await this.#browser.send("Target.closeTarget", { targetId });
    while (await this.isOpen("/popup.html")) await new Promise((done) => setTimeout(done, 50));
    await this.clickIcon();
    return this.#attach("/popup.html");
  }

  /** Opens the popup and pins it. */
  async openPanel(): Promise<Popup> {
    const popup = await this.openPopup();
    while ((await popup.text("#title")) === "") await new Promise((done) => setTimeout(done, 50));
    // Not awaited: the popup closes, so it may never answer.
    popup.click("header .toggle-panel").catch(() => {});
    return this.#attach("/panel.html");
  }
}

export const test = base.extend<{ extension: Extension }>({
  extension: async ({}, use) => {
    const server = createServer((request, response) => {
      const html = pages[new URL(request.url!, "http://localhost").pathname];
      response.writeHead(html ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(html);
    }).listen(0);
    await new Promise((ready) => server.once("listening", ready));
    const dist = path.resolve("dist");
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      headless: true,
      viewport: { width: 1200, height: 800 },
      args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, "--enable-unsafe-extension-debugging"],
    });
    const browser = await context.browser()!.newBrowserCDPSession();
    await use(new Extension(context, browser, `http://localhost:${(server.address() as AddressInfo).port}`));
    await context.close();
    server.close();
  },
});
export { expect } from "@playwright/test";

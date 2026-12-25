import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { test as base, chromium, type BrowserContext, type CDPSession } from "@playwright/test";
import { CHATS } from "../../src/shared/chats.ts";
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
  /** The text of the preview, which is only written while it is open. Opens it if need be. */
  preview = () => this.evaluate<string>("if (document.querySelector('#preview-body').hidden) document.querySelector('#preview-toggle').click(); document.querySelector('#preview').textContent");
  /** As if the computer were set to it. */
  prefers = (scheme: "light" | "dark") => this.#send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
  async screenshot(): Promise<Buffer> {
    return Buffer.from((await this.#send("Page.captureScreenshot", { format: "png" })).data, "base64");
  }
}

/** What a stand-in for another site answers, by path. An address starting with http is a redirect. */
type Site = (path: string) => string;

export class Extension {
  /** By host, without `.localhost`. */
  readonly sites: Record<string, Site>;
  readonly context: BrowserContext;
  readonly url: string;
  #browser: CDPSession;
  constructor(context: BrowserContext, browser: CDPSession, url: string, sites: Record<string, Site>) {
    this.context = context;
    this.sites = sites;
    this.#browser = browser;
    this.url = url;
  }

  get page() {
    return this.context.pages()[0]!;
  }

  async #targets(page: string) {
    return (await this.#browser.send("Target.getTargets")).targetInfos.filter((t) => t.url.endsWith(page));
  }

  /** Clicks the toolbar icon on the tab at `path`, which can be a full address, or on the first tab from the test server. */
  async clickIcon(path = ""): Promise<void> {
    const { extensions } = await this.#browser.send("Extensions.getExtensions");
    const { targetInfos } = await this.#browser.send("Target.getTargets", { filter: [{ type: "tab" }] });
    const wanted = path.startsWith("http") ? path : this.url + path;
    // Stand-ins for other sites are on names such as dev.localhost.
    const tab = targetInfos.find((t) => t.url.startsWith(wanted)) ?? targetInfos.find((t) => t.url.replace(/\/\/[^/]+\.localhost/, "//localhost").startsWith(wanted))!;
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

  /** Chrome opens them with a popup that `clickIcon` brings up, and they write its size in a corner, which would be in a picture. */
  async closeDevTools(): Promise<void> {
    const { targetInfos } = await this.#browser.send("Target.getTargets", { filter: [{ type: "page" }] });
    for (const { targetId, url } of targetInfos) if (url.startsWith("devtools://")) await this.#browser.send("Target.closeTarget", { targetId });
  }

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

/**
 * A copy of the extension that opens stand-ins on this computer in place of the real chats. Without
 * `access` it is as if the user had limited which sites the extension may use.
 */
async function withLocalChats(dist: string, port: number, access: boolean): Promise<string> {
  const copy = await mkdtemp(path.join(tmpdir(), "record-to-markdown-"));
  await cp(dist, copy, { recursive: true });
  const localize = (code: string) =>
    CHATS.flatMap(({ origins }) => origins)
      .map((origin) => new URL(origin.replace("*", "")).host)
      .reduce((text, host) => text.replaceAll(`https://${host}/*`, `http://${host}.localhost/*`).replaceAll(`https://${host}/`, `http://${host}.localhost:${port}/`), code);
  for (const file of ["manifest.json", "popup.js", "background.js"]) await writeFile(path.join(copy, file), localize(await readFile(path.join(copy, file), "utf8")));
  if (!access) {
    const { host_permissions, ...manifest } = JSON.parse(await readFile(path.join(copy, "manifest.json"), "utf8"));
    await writeFile(path.join(copy, "manifest.json"), JSON.stringify({ ...manifest, optional_host_permissions: host_permissions }));
  }
  return copy;
}

export const test = base.extend<{ chats: "real" | "local" | "refused"; flags: string[]; extension: Extension }>({
  // The real ones cannot be reached from a test, so this suits those that open none.
  chats: ["real", { option: true }],
  /** Settings of the browser, such as for a larger screen. The usual one is too low for all of the popup. */
  flags: [[], { option: true }],
  extension: async ({ chats, flags }, use) => {
    const sites: Record<string, Site> = {};
    const server = createServer((request, response) => {
      const { pathname } = new URL(request.url!, "http://localhost");
      const html = sites[request.headers.host!.replace(/\.localhost:\d+$/, "")]?.(pathname) ?? pages[pathname];
      if (html?.startsWith("http")) return void response.writeHead(302, { location: html }).end();
      response.writeHead(html ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(html);
    }).listen(0);
    await new Promise((ready) => server.once("listening", ready));
    const dist = chats === "real" ? path.resolve("dist") : await withLocalChats(path.resolve("dist"), (server.address() as AddressInfo).port, chats === "local");
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      headless: true,
      viewport: { width: 1200, height: 800 },
      args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, "--enable-unsafe-extension-debugging", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE *.localhost", ...flags],
    });
    const browser = await context.browser()!.newBrowserCDPSession();
    await use(new Extension(context, browser, `http://localhost:${(server.address() as AddressInfo).port}`, sites));
    await context.close();
    server.close();
    if (chats !== "real") await rm(dist, { recursive: true });
  },
});
export { expect } from "@playwright/test";

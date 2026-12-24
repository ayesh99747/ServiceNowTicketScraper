// Renders src/icons/icon.svg to the PNG sizes Chrome needs. Run by hand after changing the SVG.
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const svg = await readFile("src/icons/icon.svg", "utf8");
const browser = await chromium.launch();
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw}</style>${svg}`);
  await page.screenshot({ path: `src/icons/${size}.png`, omitBackground: true });
}
await browser.close();

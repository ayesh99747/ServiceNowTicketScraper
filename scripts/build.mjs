import { cp, mkdir, rm } from "node:fs/promises";
import { context } from "esbuild";

const watch = process.argv.includes("--watch");

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await Promise.all([
  cp("src/manifest.json", "dist/manifest.json"),
  cp("src/popup/popup.html", "dist/popup.html"),
  // The same page, pinned to the side. It tells which one it is by its address.
  cp("src/popup/popup.html", "dist/panel.html"),
  cp("src/popup/popup.css", "dist/popup.css"),
  cp("src/icons", "dist/icons", { recursive: true, filter: (p) => !p.endsWith(".svg") }),
]);

const ctx = await context({
  entryPoints: { content: "src/content/index.ts", popup: "src/popup/popup.ts" },
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome123",
  logLevel: "info",
});

if (watch) {
  // Static files are copied once: restart the watcher after editing HTML, CSS or the manifest.
  await ctx.watch();
} else {
  await ctx.rebuild();
  await ctx.dispose();
}

import { watch as watchFiles } from "node:fs";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { context } from "esbuild";

const watch = process.argv.includes("--watch");

async function copyStatic() {
  const [manifest, { version }] = await Promise.all(["src/manifest.json", "package.json"].map(async (path) => JSON.parse(await readFile(path, "utf8"))));
  await Promise.all([
    // The version is kept in package.json only.
    writeFile("dist/manifest.json", `${JSON.stringify({ ...manifest, version }, null, 2)}\n`),
    cp("src/managed-schema.json", "dist/managed-schema.json"),
    cp("src/popup/popup.html", "dist/popup.html"),
    // The same page, pinned to the side. It tells which one it is by its address.
    cp("src/popup/popup.html", "dist/panel.html"),
    cp("src/popup/popup.css", "dist/popup.css"),
    cp("src/popup/logos", "dist/logos", { recursive: true }),
    cp("src/icons", "dist/icons", { recursive: true, filter: (p) => !p.endsWith(".svg") }),
  ]);
}

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await copyStatic();

const ctx = await context({
  entryPoints: { content: "src/content/index.ts", popup: "src/popup/popup.ts", background: "src/background/index.ts" },
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome123",
  logLevel: "info",
});

if (watch) {
  await ctx.watch();
  // Watches folders, because editors often replace a file rather than write to it.
  let timer;
  for (const folder of ["src", "src/popup"]) {
    watchFiles(folder, (_event, name) => {
      if (!/\.(json|html|css)$/.test(name ?? "")) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        copyStatic().then(
          () => console.log(`Copied static files after a change to ${name}`),
          (error) => console.error(`Could not copy static files: ${error.message}`), // Such as a manifest saved half-edited.
        );
      }, 100);
    });
  }
} else {
  await ctx.rebuild();
  await ctx.dispose();
}

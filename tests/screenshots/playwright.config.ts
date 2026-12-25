import { defineConfig } from "@playwright/test";

/** Takes the pictures in the README. `npm run screenshots`. */
export default defineConfig({ testDir: ".", testMatch: "screenshots.ts", workers: 4, fullyParallel: true, timeout: 30_000, reporter: "list", outputDir: "../../test-results" });

import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 20_000,
  expect: { timeout: 6_000 },
  reporter: "list",
});

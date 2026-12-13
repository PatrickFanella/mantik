import { defineConfig } from "@playwright/test";

// Browser checks of `mantik web` against a fake service (docs/reference/web-app.md,
// "Browser checks"). `make web-e2e` builds the binary and runs them; they are
// not part of `make verify`. Each worker starts its own mantik web and fake
// service on free ports, with a temporary home, sign-in key and token (see
// e2e/harness.ts).
export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]] : "list",
  use: {
    // The harness points baseURL at the worker's mantik web.
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});

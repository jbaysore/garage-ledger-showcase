import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  timeout: 60000,
  use: {
    channel:
      process.env.PLAYWRIGHT_CHANNEL ||
      (process.platform === "win32" ? "chrome" : undefined),
    baseURL: "http://127.0.0.1:3881/garage-ledger/",
    viewport: { width: 1440, height: 1050 },
    headless: true,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node e2e/serve.mjs",
    url: "http://127.0.0.1:3881/garage-ledger/api/health",
    reuseExistingServer: false,
    timeout: 30000,
  },
  reporter: "list",
});

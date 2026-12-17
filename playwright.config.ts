import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";

// Browser journey against a real server on the test database, using the Chrome already installed.
config({ path: ".env.test", override: true, quiet: true });
if (!process.env.ADMIN_DATABASE_URL?.includes("cafeos_test")) throw new Error("E2E tests must run against cafeos_test (run `npm run db:setup`).");

const PORT = 3200;
const BASE = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 240_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: { ...devices["Desktop Chrome"], channel: "chrome", baseURL: BASE, screenshot: "only-on-failure", trace: "retain-on-failure" },
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `${BASE}/api/health`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: { ...(process.env as Record<string, string>), NEXT_DIST_DIR: ".next-test", NEXT_PUBLIC_APP_URL: BASE, NEXT_TELEMETRY_DISABLED: "1" },
  },
});

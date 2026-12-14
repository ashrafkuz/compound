import { defineConfig, devices } from "@playwright/test";

const PORT = 3000;
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

/**
 * E2E against the local web app and the local `plug` database (migrated + seeded). Never touches a real
 * ATS: only the dev-only routes and the mock ATS are used. Run with `npx playwright test --trace off`.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "off",
    actionTimeout: 30_000,
    navigationTimeout: 90_000,
  },
  projects: [
    { name: "mobile-chromium", use: { ...devices["Pixel 7"], browserName: "chromium" } },
  ],
  webServer: {
    command: "pnpm --filter @plug/web dev",
    url: `${baseURL}/login`,
    reuseExistingServer: true,
    timeout: 240_000,
    env: {
      PLUG_ENV: "local",
      DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://postgres@localhost:54322/plug",
    },
  },
});

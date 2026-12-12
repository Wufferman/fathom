import { defineConfig, devices } from "@playwright/test";

/**
 * E2E runs against the in-browser demo build (local runtime: sql.js + IndexedDB, seeded data).
 * Each test gets a fresh browser context, hence a fresh seeded database.
 */
const PORT = 4174;
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL: `http://localhost:${PORT}/`, trace: "off", locale: "en-GB" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm --filter @kestrel/web run build:local && pnpm --filter @kestrel/web exec vite preview --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});

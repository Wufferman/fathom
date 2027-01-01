import { resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * Two projects:
 *  - local:  the in-browser demo build (sql.js + IndexedDB). Each test gets a fresh browser context, hence a fresh
 *            seeded database.
 *  - server: the Fastify server (in-memory SQLite, demo seed) serving the server-mode SPA, with a mock OpenID
 *            provider for single sign-on and a mailbox that takes its mail. Tests share one database and run serially.
 */
const LOCAL = 4174;
const SERVER = 4175;
const IDP = 4176;
/** Takes mail (see mailbox.ts), and lists it on the next port. */
const MAILBOX = 4177;
const reuse = !process.env.CI;
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { trace: "off", locale: "en-GB" },
  projects: [
    {
      name: "local",
      testMatch: "demo.spec.ts",
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${LOCAL}/` },
    },
    {
      name: "server",
      testMatch: "server.spec.ts",
      fullyParallel: false,
      use: { ...devices["Desktop Chrome"], baseURL: `http://localhost:${SERVER}/` },
    },
  ],
  webServer: [
    {
      command: `pnpm --filter @fathom/web run build:local && pnpm --filter @fathom/web exec vite preview --port ${LOCAL} --strictPort`,
      port: LOCAL,
      reuseExistingServer: reuse,
      timeout: 180_000,
    },
    {
      command: `pnpm --filter @fathom/server exec tsx test/support/mock-idp.ts`,
      env: { MOCK_IDP_PORT: String(IDP) },
      url: `http://localhost:${IDP}/.well-known/openid-configuration`,
      reuseExistingServer: reuse,
      timeout: 60_000,
    },
    {
      command: `pnpm --filter @fathom/server exec tsx test/support/mailbox.ts`,
      env: { MAILBOX_PORT: String(MAILBOX), MAILBOX_HTTP_PORT: String(MAILBOX + 1) },
      url: `http://localhost:${MAILBOX + 1}`,
      reuseExistingServer: reuse,
      timeout: 60_000,
    },
    {
      command: `pnpm --filter @fathom/web run gen:demo-files && pnpm --filter @fathom/web exec vite build --outDir dist-server --emptyOutDir && pnpm --filter @fathom/server exec tsx src/main.ts`,
      env: {
        PORT: String(SERVER),
        HOST: "127.0.0.1",
        DB_URL: "sqlite::memory:",
        SEED_DEMO: "true",
        VULN_FEED: "demo",
        DEMO_CONNECTOR: "true",
        STATIC_DIR: resolve("apps/web/dist-server"),
        PUBLIC_URL: `http://localhost:${SERVER}`,
        OIDC_ISSUER: `http://localhost:${IDP}`,
        OIDC_ALLOW_INSECURE_HTTP: "true",
        OIDC_CLIENT_ID: "fathom",
        OIDC_CLIENT_SECRET: "s3cret",
        OIDC_AUTO_PROVISION: "true",
        OIDC_LABEL: "Sign in with Demo SSO",
      },
      url: `http://localhost:${SERVER}/healthz`,
      reuseExistingServer: reuse,
      timeout: 180_000,
    },
  ],
});

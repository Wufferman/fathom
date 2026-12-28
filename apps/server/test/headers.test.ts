import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createRuntime } from "../src/runtime.js";
import { readConfig } from "../src/config.js";

async function make(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "fathom-static-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>x</title>");
  writeFileSync(join(dir, "assets", "app-abc123.js"), "console.log(1)");
  const cfg = readConfig({ DB_URL: "sqlite::memory:", STATIC_DIR: dir, ...env });
  const rt = await createRuntime(cfg, () => undefined);
  const app = await buildApp(rt.kernel, cfg);
  return {
    app,
    close: async () => {
      await app.close();
      await rt.close();
    },
  };
}

describe("security headers (plain HTTP evaluation install)", () => {
  let s: { app: FastifyInstance; close: () => Promise<void> };
  beforeAll(async () => {
    s = await make({});
  }, 60000);
  afterAll(() => s.close());

  it("sets a strict CSP without HTTPS-only directives", async () => {
    const h = (await s.app.inject({ url: "/" })).headers;
    const csp = String(h["content-security-policy"]);
    for (const d of [
      "default-src 'self'",
      "script-src 'self' 'wasm-unsafe-eval'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "script-src-attr 'none'",
    ])
      expect(csp).toContain(d);
    expect(csp).not.toMatch(/[\s;]'unsafe-eval'/);
    expect(csp).not.toContain("upgrade-insecure-requests");
    expect(h["strict-transport-security"]).toBeUndefined();
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("no-referrer");
    expect(h["cross-origin-opener-policy"]).toBe("same-origin");
    expect(String(h["permissions-policy"])).toContain("camera=()");
    expect(h["cache-control"]).toBe("no-cache");
  });

  it("marks API responses no-store and serves hashed assets as immutable", async () => {
    expect((await s.app.inject({ url: "/api/org" })).headers["cache-control"]).toBe("no-store");
    expect((await s.app.inject({ url: "/assets/app-abc123.js" })).headers["cache-control"]).toContain(
      "immutable",
    );
  });

  it("returns 404 for missing files instead of the SPA shell, and the shell for app routes", async () => {
    expect((await s.app.inject({ url: "/assets/missing.js" })).statusCode).toBe(404);
    const route = await s.app.inject({ url: "/risks/123" });
    expect(route.statusCode).toBe(200);
    expect(route.body).toContain("<title>");
  });
});

describe("security headers behind HTTPS", () => {
  let s: { app: FastifyInstance; close: () => Promise<void> };
  beforeAll(async () => {
    s = await make({ COOKIE_SECURE: "true" });
  }, 60000);
  afterAll(() => s.close());

  it("adds HSTS and upgrade-insecure-requests and uses a __Host- session cookie", async () => {
    const h = (await s.app.inject({ url: "/" })).headers;
    expect(h["strict-transport-security"]).toBe("max-age=63072000; includeSubDomains");
    expect(String(h["content-security-policy"])).toContain("upgrade-insecure-requests");
    await s.app.inject({
      method: "POST",
      url: "/api/setup/bootstrap",
      payload: { email: "a@example.com", displayName: "A", password: "correct horse battery", orgName: "X" },
    });
    const login = await s.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "a@example.com", password: "correct horse battery" },
    });
    const cookie = String(login.headers["set-cookie"]);
    expect(cookie).toMatch(/^__Host-fathom_session=/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Domain=/i);
    const me = await s.app.inject({ url: "/api/auth/me", headers: { cookie: cookie.split(";")[0]! } });
    expect(me.statusCode).toBe(200);
  });
});

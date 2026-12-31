import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createRuntime } from "../src/runtime.js";
import { readConfig } from "../src/config.js";

describe("server API (sqlite in-memory)", () => {
  let app: FastifyInstance;
  let close: () => Promise<void>;
  let cookie = "";
  let csrf = "";
  beforeAll(async () => {
    const cfg = { ...readConfig({}), dbUrl: process.env.TEST_DB_URL ?? "sqlite::memory:", seedDemo: false };
    const rt = await createRuntime(cfg, () => undefined);
    close = rt.close;
    app = await buildApp(rt.kernel, cfg);
  }, 60000);
  afterAll(async () => {
    await app.close();
    await close();
  });

  const req = (method: string, url: string, payload?: unknown) =>
    app.inject({
      method: method as "GET",
      url,
      payload: payload as object,
      headers: { cookie, ...(csrf ? { "x-csrf-token": csrf } : {}) },
    });

  it("bootstraps the first admin once and logs in", async () => {
    const org = await req("GET", "/api/org");
    expect(org.json().hasUsers).toBe(false);
    const b = await req("POST", "/api/setup/bootstrap", {
      email: "admin@example.com",
      displayName: "Admin",
      password: "correct horse battery",
      orgName: "ACME",
    });
    expect(b.statusCode).toBe(200);
    expect(
      (
        await req("POST", "/api/setup/bootstrap", {
          email: "x@example.com",
          displayName: "X",
          password: "correct horse battery",
          orgName: "ACME",
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await req("POST", "/api/auth/login", { email: "admin@example.com", password: "wrong-password" }))
        .statusCode,
    ).toBe(401);
    const login = await req("POST", "/api/auth/login", {
      email: "admin@example.com",
      password: "correct horse battery",
    });
    expect(login.statusCode).toBe(200);
    const set = String(login.headers["set-cookie"]);
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=Lax/i);
    cookie = set.split(";")[0]!;
    csrf = login.json().csrf;
  });

  it("requires auth and CSRF", async () => {
    expect((await app.inject({ method: "GET", url: "/api/dashboard" })).statusCode).toBe(401);
    const noCsrf = await app.inject({
      method: "PUT",
      url: "/api/org",
      payload: { name: "X" },
      headers: { cookie },
    });
    expect(noCsrf.statusCode).toBe(403);
    // A percent-encoded path must not slip past the CSRF check: /%6frg (the router reads it as /org) still needs
    // the token, even though the raw address does not start with /api/.
    const encodedNoCsrf = await app.inject({
      method: "PUT",
      url: "/%61pi/org",
      payload: { name: "X" },
      headers: { cookie },
    });
    expect(encodedNoCsrf.statusCode).toBe(403);
    expect((await req("PUT", "/api/org", { name: "ACME ApS" })).statusCode).toBe(200);
  });

  it("throttles sign-in per account, whatever address the caller claims", async () => {
    // Behind a trusted proxy the per-address limit keys on the caller's X-Forwarded-For, so a fresh address each
    // time slips past it. A separate app with trustProxy on reproduces that: only the per-account cap should hold.
    const cfg2 = { ...readConfig({ TRUST_PROXY: "true" }), dbUrl: "sqlite::memory:", seedDemo: false };
    const rt2 = await createRuntime(cfg2, () => undefined);
    const app2 = await buildApp(rt2.kernel, cfg2);
    try {
      const guess = (xff: string) =>
        app2.inject({
          method: "POST",
          url: "/api/auth/login",
          headers: { "x-forwarded-for": xff },
          payload: { email: "nobody@example.com", password: "wrong-password" },
        });
      // Ten wrong guesses from ten different addresses each dodge the per-address limit and reach the password
      // check; the eleventh is refused for the account, so rotating the address buys no extra guesses.
      for (let i = 0; i < 10; i++) expect((await guess(`203.0.113.${i}`)).statusCode).toBe(401);
      expect((await guess("203.0.113.99")).statusCode).toBe(429);
    } finally {
      await app2.close();
      await rt2.close();
    }
  });

  it("runs the setup wizard and serves the SoA over REST", async () => {
    const r = await req("POST", "/api/setup/complete", {
      orgName: "ACME ApS",
      templateId: "iso27001-lean",
      frameworks: ["urn:fathom:iso27001:2022"],
      modules: ["assets", "risks"],
      defaultDepth: 1,
      language: "en",
    });
    expect(r.statusCode, r.body).toBe(200);
    const fws = (await req("GET", "/api/frameworks")).json();
    const soa = (await req("GET", `/api/soa/${fws[0].id}`)).json();
    expect(soa.rows).toHaveLength(93);
    const created = await req("POST", "/api/risks/risk", { title: "Server risk", likelihood: 2, impact: 3 });
    expect(created.json().inherent_score).toBe(6);
    expect((await req("PUT", "/api/modules/risks/enabled", { enabled: false })).statusCode).toBe(200);
    expect((await req("GET", "/api/risks/risk")).json().error.code).toBe("module_disabled");
  });

  it("publishes OpenAPI and security headers", async () => {
    const spec = (await req("GET", "/api/openapi.json")).json();
    expect(spec.paths["/api/soa/{frameworkId}"].get.operationId).toBe("soa.get");
    const h = (await req("GET", "/healthz")).headers;
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-content-type-options"]).toBe("nosniff");
  });

  it("audit chain verifies", async () => {
    const v = (await req("GET", "/api/audit/verify")).json();
    expect(v.ok).toBe(true);
    expect(v.entries).toBeGreaterThan(5);
  });
});

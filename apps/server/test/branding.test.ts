import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createRuntime } from "../src/runtime.js";
import { readConfig } from "../src/config.js";

const PW = "correct horse battery";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

async function make(env: Record<string, string> = {}) {
  const cfg = readConfig({ DB_URL: "sqlite::memory:", ...env });
  const rt = await createRuntime(cfg, () => undefined);
  const app = await buildApp(rt.kernel, cfg);
  await app.inject({
    method: "POST",
    url: "/api/setup/bootstrap",
    payload: { email: "admin@example.com", displayName: "Admin", password: PW, orgName: "ACME" },
  });
  const r = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { email: "admin@example.com", password: PW },
  });
  const s = { cookie: String(r.headers["set-cookie"] ?? "").split(";")[0]!, csrf: r.json().csrf as string };
  const put = (payload: object) =>
    app.inject({
      method: "PUT",
      url: "/api/branding",
      payload,
      headers: { cookie: s.cookie, "x-csrf-token": s.csrf },
    });
  return {
    app,
    kernel: rt.kernel,
    put,
    close: async () => {
      await app.close();
      await rt.close();
    },
  };
}

describe("white-labelling", () => {
  it("serves defaults publicly, saves changes, audits without logo bytes and resets", async () => {
    const t = await make();
    try {
      const get = async () => (await t.app.inject({ url: "/api/branding" })).json();
      const d = await get();
      expect(d).toMatchObject({ name: "Fathom", accent: "#0f766e", locked: false, customised: false });
      expect(d.palette["600"]).toMatch(/^#[0-9a-f]{6}$/);

      expect((await t.put({ name: "Acme Trust", accent: "#7c3aed", logo: PNG })).statusCode).toBe(200);
      const b = await get();
      expect(b).toMatchObject({ name: "Acme Trust", accent: "#7c3aed", logo: PNG, customised: true });
      expect(Object.values(b.palette)).toContain("#7c3aed");

      expect((await t.put({ accent: "teal" })).statusCode).toBe(400);
      expect((await t.put({ logo: "data:text/html;base64,PHNjcmlwdD4=" })).statusCode).toBe(400);

      const audit = await t.kernel.store.table("audit_log").list({ action: "branding.update" });
      expect(JSON.stringify(audit)).toContain("(image)");
      expect(JSON.stringify(audit)).not.toContain("iVBORw0KGgo");

      expect((await t.put({ reset: true })).statusCode).toBe(200);
      expect(await get()).toMatchObject({ name: "Fathom", customised: false, logo: null });
    } finally {
      await t.close();
    }
  }, 60000);

  it("takes installation defaults from BRAND_* and refuses changes when locked", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fathom-brand-"));
    const svg = join(dir, "logo.svg");
    writeFileSync(
      svg,
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
    );
    const t = await make({
      BRAND_NAME: "Northwind ISMS",
      BRAND_ACCENT: "#1d4ed8",
      BRAND_LOGO_FILE: svg,
      BRAND_LOCKED: "true",
    });
    try {
      const b = (await t.app.inject({ url: "/api/branding" })).json();
      expect(b).toMatchObject({ name: "Northwind ISMS", accent: "#1d4ed8", locked: true });
      expect(b.logo).toMatch(/^data:image\/svg\+xml;base64,/);
      const r = await t.put({ name: "Other" });
      expect(r.statusCode).toBe(403);
      expect(r.json().error.code).toBe("branding_locked");
    } finally {
      await t.close();
    }
  }, 60000);

  it("rejects an invalid BRAND_ACCENT at start-up", () => {
    expect(() => readConfig({ BRAND_ACCENT: "blue" })).toThrow();
  });
});

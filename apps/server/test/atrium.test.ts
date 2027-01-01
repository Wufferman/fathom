import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { createHash } from "node:crypto";
import { confirmProof, connectTokenHash } from "@atrium/sdk";
import { SYSTEM_ACTOR } from "@fathom/core";
import { buildApp } from "../src/app.js";
import { createRuntime } from "../src/runtime.js";
import { readConfig } from "../src/config.js";
import { FanOutNotifier, atriumServices } from "../src/atrium.js";

const ATRIUM = "https://atrium.example.com";
const CONNECT = "atr_con_test-token-for-fathom";
const env = {
  DB_URL: "sqlite::memory:",
  PUBLIC_URL: "https://fathom.example.com",
  VULN_FEED: "off",
  ATRIUM_URL: ATRIUM,
  ATRIUM_CONNECT_TOKEN: CONNECT,
  ATRIUM_CLIENT_SECRET: "client-secret",
};

describe("without ATRIUM_URL", () => {
  it("serves nothing for Atrium and keeps refusing to be framed", async () => {
    const cfg = readConfig({ DB_URL: "sqlite::memory:", VULN_FEED: "off" });
    expect(cfg.atrium.enabled).toBe(false);
    expect(cfg.oidc).toBeNull();
    expect(atriumServices(cfg)).toEqual({});
    const rt = await createRuntime(cfg, () => undefined);
    const app = await buildApp(rt.kernel, cfg);
    const health = await app.inject({ url: "/healthz" });
    expect(health.headers["x-frame-options"]).toBe("DENY");
    expect(health.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect((await app.inject({ url: "/.well-known/atrium.json" })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: "/mcp", payload: {} })).statusCode).toBe(404);
    await app.close();
    await rt.close();
  });
});

describe("with ATRIUM_URL", () => {
  let app: FastifyInstance;
  let close: () => Promise<void>;
  let kernel: Awaited<ReturnType<typeof createRuntime>>["kernel"];
  let key: CryptoKey;
  const kid = "k1";

  const token = async (claims: Record<string, unknown>, typ = "at+jwt") =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "ML-DSA-65", typ, kid })
      .setIssuer(`${ATRIUM}/oidc`)
      .setAudience("fathom")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(key);
  const mcp = async (bearer: string | null, body: unknown) =>
    app.inject({
      method: "POST",
      url: "/mcp",
      headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
      payload: body as object,
    });
  const personToken = (email: string, roles: string[]) =>
    token({
      sub: "u-1",
      client_id: "atrium-mcp",
      act: { sub: "atrium-mcp" },
      scope: "mcp",
      cap: "mcp",
      email,
      roles,
    });

  beforeAll(async () => {
    const pair = await generateKeyPair("ML-DSA-65"); // what Atrium signs with for Fathom
    key = pair.privateKey as CryptoKey;
    const jwks = createLocalJWKSet({
      keys: [{ ...(await exportJWK(pair.publicKey)), kid, alg: "ML-DSA-65", use: "sig" }],
    });
    const cfg = readConfig(env);
    const rt = await createRuntime(cfg, () => undefined);
    close = rt.close;
    kernel = rt.kernel;
    app = await buildApp(rt.kernel, cfg, { atrium: { jwks } });
    await app.inject({
      method: "POST",
      url: "/api/setup/bootstrap",
      payload: {
        email: "admin@example.com",
        displayName: "Admin",
        password: "correct horse battery",
        orgName: "ACME",
      },
    });
  }, 60000);
  afterAll(async () => {
    await app.close();
    await close();
  });

  it("serves a valid manifest", async () => {
    const r = await app.inject({ url: "/.well-known/atrium.json" });
    expect(r.statusCode).toBe(200);
    const m = r.json();
    expect(m).toMatchObject({
      atrium: 1,
      id: "fathom",
      baseUrl: "https://fathom.example.com",
      health: "/healthz",
      mcp: { url: "/mcp" },
    });
    expect(m.roles.map((x: { id: string }) => x.id)).toEqual([
      "admin",
      "isms_manager",
      "contributor",
      "auditor",
      "viewer",
    ]);
    expect(m.events.emits).toEqual(["fathom.cve.matched@1"]);
  });

  it("lets only Atrium frame its pages", async () => {
    const r = await app.inject({ url: "/healthz" });
    expect(r.headers["x-frame-options"]).toBeUndefined();
    expect(r.headers["content-security-policy"]).toContain(`frame-ancestors 'self' ${ATRIUM}`);
  });

  it("signs in through Atrium unless another issuer is set", () => {
    const cfg = readConfig(env);
    expect(cfg.oidc).toMatchObject({
      issuer: `${ATRIUM}/oidc`,
      clientId: "fathom",
      roleClaim: "roles",
      tokenAuth: "client_secret_basic",
      autoProvision: true,
    });
    expect(cfg.oidc!.roleMap["isms_manager"]).toEqual(["isms_manager"]);
    expect(() => readConfig({ ...env, PUBLIC_URL: undefined })).toThrow(/PUBLIC_URL/);
  });

  it("answers the connect challenge for its own Atrium only", async () => {
    const challenge = { atrium: ATRIUM, system: "fathom", nonce: "0123456789abcdef0123" };
    const ok = await app.inject({ method: "POST", url: "/.well-known/atrium-confirm", payload: challenge });
    expect(ok.json().proof).toBe(await confirmProof(await connectTokenHash(CONNECT), challenge));
    const other = await app.inject({
      method: "POST",
      url: "/.well-known/atrium-confirm",
      payload: { ...challenge, atrium: "https://evil.example.com" },
    });
    expect(other.statusCode).toBe(403);
  });

  it("offers read-only MCP tools as the person, limited by their Fathom roles", async () => {
    expect((await mcp(null, { jsonrpc: "2.0", id: 1, method: "tools/list" })).statusCode).toBe(401);
    expect(
      (
        await mcp(await token({ sub: "x", client_id: "x", scope: "search", cap: "search@1" }), {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await mcp(await personToken("nobody@example.com", ["viewer"]), {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
        })
      ).statusCode,
    ).toBe(403);

    for (const role of ["viewer", "auditor", "contributor", "isms_manager", "admin"]) {
      const list = await mcp(await personToken("admin@example.com", [role]), {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      });
      const tools = list.json().result.tools as { name: string; annotations: { readOnlyHint: boolean } }[];
      expect(tools.map((t) => t.name)).toEqual(["list_records", "get_record", "search", "report"]);
      expect(tools.every((t) => t.annotations.readOnlyHint)).toBe(true);
      // Short: a model reads all of it on every turn (it was 18,500 characters with a tool per operation).
      expect(JSON.stringify(tools).length).toBeLessThan(4000);
    }
  });

  const use = async (name: string, args: unknown, roles = ["viewer"]) => {
    const r = (
      await mcp(await personToken("admin@example.com", roles), {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name, arguments: args },
      })
    ).json();
    return {
      error: !!(r.error ?? r.result?.isError),
      text: String(r.error?.message ?? r.result.content[0].text),
    };
  };

  it("lets MCP do no more than the person's role: nothing is written, and the audit log is for who may see it", async () => {
    await kernel.setEnabled("risks", true, SYSTEM_ACTOR, { withDependencies: true });
    const before = await kernel.store.table("risk").count();
    for (const roles of [["viewer"], ["admin"]])
      for (const name of ["risk_create", "risk.create", "risk_list", "users_create", "backup_export"])
        expect((await use(name, { title: "x", likelihood: 1, impact: 1 }, roles)).error).toBe(true);
    for (const type of ["risk.create", "session", "audit_log", "constructor", "__proto__"])
      expect((await use("list_records", { type }, ["admin"])).text).toMatch(/^No record type/);
    expect((await use("report", { name: "backup.export" }, ["admin"])).error).toBe(true);
    expect((await use("report", { name: "constructor" }, ["admin"])).error).toBe(true);
    expect(await kernel.store.table("risk").count()).toBe(before);
    expect((await use("report", { name: "audit_log" })).error).toBe(true);
    expect((await use("report", { name: "audit_log" }, ["admin"])).text).toMatch(/: \w+\.\w+/);
  });

  it("filters, counts and sorts records over MCP, with names instead of ids", async () => {
    await kernel.setEnabled("risks", true, SYSTEM_ACTOR, { withDependencies: true });
    const me = (await kernel.store.table("app_user").find({ email: "admin@example.com" }))!.id;
    const asset = await kernel.invoke<{ id: string }>("asset.create", { name: "Till system" }, SYSTEM_ACTOR);
    // 5 × 4 = 20 is more than 16 although it does not hold "16": scores compare as numbers.
    for (const [title, likelihood, impact, more] of [
      ["Tills fail on a Saturday", 5, 4, { owner_id: me, asset_id: asset.id }],
      ["Tills run old software", 4, 4, { owner_id: me }],
      ["Tills are stolen", 1, 2, {}],
    ] as const)
      await kernel.invoke("risk.create", { title, likelihood, impact, ...more }, SYSTEM_ACTOR);

    const high = await use("list_records", {
      type: "risks",
      q: "tills",
      where: { inherent_score: ">=16" },
      sort: "-inherent_score",
    });
    expect(high.text).toMatch(/^2 of \d+ risk records match/);
    expect(high.text.indexOf("Saturday")).toBeLessThan(high.text.indexOf("old software"));
    expect(high.text).toContain("| Admin |");
    expect(high.text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);

    const byOwner = await use("list_records", { type: "risk", q: "tills", count_by: "owner" });
    expect(byOwner.text).toContain("Admin: 2");
    expect(byOwner.text).toContain("(empty): 1");
    expect((await use("list_records", { type: "risk", q: "tills", where: { owner: "empty" } })).text).toMatch(
      /^1 of/,
    );
    const page = await use("list_records", { type: "risk", q: "tills", limit: 1 });
    expect(page.text).toMatch(/2 more not shown.*offset 1/);

    // Mistakes are answered with what would be right, never with a wrong list.
    expect((await use("list_records", { type: "risk", where: { colour: "red" } })).text).toMatch(
      /no field "colour". Fields: title, asset/,
    );
    expect((await use("list_records", { type: "risk", where: { status: "offen" } })).text).toMatch(
      /status is one of open/,
    );
    expect((await use("list_records", { type: "risk", where: { inherent_score: "high" } })).text).toMatch(
      /is a number/,
    );
    expect((await use("list_records", { type: "risk", where: { title: ">=3" } })).text).toMatch(/is text/);

    const one = await use("get_record", { record: "till system" });
    expect(one.text).toMatch(/^asset: Till system/);
    expect(one.text).toContain("- risk: Tills fail on a Saturday");
    expect((await use("get_record", { record: "tills" })).text).toMatch(/^3 records match/);
    expect((await use("search", { q: "Saturday" })).text).toContain("risk: Tills fail on a Saturday");
    expect((await use("report", { name: "overview" })).text).toContain("Needs attention");
  });

  it("answers search@1 as the person, with what their Fathom roles let them see", async () => {
    if (!kernel.isEnabled("risks"))
      await kernel.setEnabled("risks", true, SYSTEM_ACTOR, { withDependencies: true });
    await kernel.invoke("asset.create", { name: "Payment gateway" }, SYSTEM_ACTOR);
    await kernel.invoke(
      "risk.create",
      { title: "Card data leak", threat: "Payment gateway breach", likelihood: 3, impact: 4 },
      SYSTEM_ACTOR,
    );
    const search = async (q: string, bearer: string | null) =>
      app.inject({
        url: `/api/atrium/search?q=${encodeURIComponent(q)}`,
        headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
      });
    const as = (email: string, roles: string[]) =>
      token({
        sub: "u-1",
        client_id: "atrium",
        act: { sub: "atrium" },
        scope: "search",
        cap: "search@1",
        email,
        roles,
      });
    expect((await search("payment", null)).statusCode).toBe(401);
    const res = await search("payment", await as("admin@example.com", ["viewer"]));
    expect(res.statusCode).toBe(200);
    // The asset's name matches (first); the risk matches by its threat.
    expect(res.json().results).toEqual([
      expect.objectContaining({
        title: "Payment gateway",
        type: "asset",
        url: expect.stringMatching(/^https:\/\/fathom\.example\.com\/assets\/./),
      }),
      expect.objectContaining({
        title: "Card data leak",
        type: "risk",
        url: expect.stringMatching(/^https:\/\/fathom\.example\.com\/risks\/./),
      }),
    ]);
    expect(
      (await search("payment breach", await as("admin@example.com", ["viewer"]))).json().results,
    ).toHaveLength(1);
    // No Fathom account, or no role in Fathom: nothing.
    expect((await search("payment", await as("nobody@example.com", ["viewer"]))).json().results).toEqual([]);
    expect((await search("payment", await as("admin@example.com", []))).json().results).toEqual([]);
  });

  it("answers attention@1 with what is overdue, for the person asking", async () => {
    for (const title of ["Patch the gateway", "Rotate the keys", "Test the restore"])
      await kernel.invoke("tasks.create", { title, dueAt: "2020-01-01T00:00:00.000Z" }, SYSTEM_ACTOR);
    const ask = async (roles: string[], scope = "attention") =>
      app.inject({
        url: "/api/atrium/attention",
        headers: {
          authorization: `Bearer ${await token({ sub: "u-1", client_id: "atrium", act: { sub: "atrium" }, scope, cap: `${scope}@1`, email: "admin@example.com", roles })}`,
        },
      });
    expect((await ask(["viewer"], "search")).statusCode).toBe(401);
    expect((await ask([])).json()).toEqual({ items: [] });
    const items = (await ask(["viewer"])).json().items as { title: string; url: string; severity: string }[];
    // Three tasks become one line, and setup steps stay on Fathom's own dashboard.
    expect(items).toContainEqual(
      expect.objectContaining({ title: "Task: 3 to look at", url: "/tasks", severity: "medium" }),
    );
    expect(items.some((i) => /setup wizard/i.test(i.title))).toBe(false);
  });

  it("accepts only events Atrium signed", async () => {
    const event = JSON.stringify({
      specversion: "1.0",
      id: "e1",
      type: "archlens.landscape.changed@1",
      source: "archlens",
      data: { landscape: "l1" },
    });
    const sig = await token(
      {
        sub: "archlens",
        event_id: "e1",
        event_type: "archlens.landscape.changed@1",
        body_sha256: createHash("sha256").update(event).digest("base64url"),
      },
      "atrium-event+jwt",
    );
    const ok = await app.inject({
      method: "POST",
      url: "/api/atrium/events",
      headers: { authorization: `Bearer ${sig}`, "content-type": "application/json" },
      payload: event,
    });
    expect(ok.statusCode).toBe(200);
    const tampered = await app.inject({
      method: "POST",
      url: "/api/atrium/events",
      headers: { authorization: `Bearer ${sig}`, "content-type": "application/json" },
      payload: event.replace("l1", "l2"),
    });
    expect(tampered.statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/atrium/events",
          payload: event,
          headers: { "content-type": "application/json" },
        })
      ).statusCode,
    ).toBe(401);
  });

  it("records incidents from other systems with incident.create@1, and keeps them current", async () => {
    const systemToken = (scope: string) =>
      token({ sub: "watchkeeper", client_id: "watchkeeper", scope, cap: "incident.create@1" });
    const post = async (bearer: string | null, payload: object) =>
      app.inject({
        method: "POST",
        url: "/api/atrium/incidents",
        headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
        payload,
      });
    const rec = {
      title: "Checkout is down",
      severity: "critical",
      description: "Checkout stopped answering",
      startedAt: "2026-12-24T10:00:00Z",
      services: ["Checkout", "Orders DB"],
      timeline: [{ at: "2026-12-24T10:00:00Z", text: "Opened: Orders DB down" }],
      source: { system: "watchkeeper", ref: "inc-1", url: "https://wk.example.com/incidents/inc-1" },
    };
    expect((await post(null, rec)).statusCode).toBe(401);
    // Fathom says so while the incidents module is off.
    if (!kernel.isEnabled("incidents")) {
      expect((await post(await systemToken("incident:write"), rec)).statusCode).toBe(409);
      await kernel.setEnabled("incidents", true, SYSTEM_ACTOR, { withDependencies: true });
    }
    expect((await post(await systemToken("inventory:read"), rec)).statusCode).toBe(401);
    expect(
      (await post(await systemToken("incident:write"), { ...rec, severity: "huge" })).json().error.message,
    ).toContain("severity");

    const first = await post(await systemToken("incident:write"), rec);
    expect(first.statusCode).toBe(201);
    const { id, url, created } = first.json();
    expect(created).toBe(true);
    expect(url).toBe(`https://fathom.example.com/incidents/${id}`);
    const row = (await kernel.store.table("incident").get(id))!;
    expect(row).toMatchObject({
      title: "Checkout is down",
      severity: "critical",
      category: "availability",
      status: "new",
      source: "watchkeeper",
      source_ref: "inc-1",
      impact: "Affected: Checkout, Orders DB",
    });
    expect(String(row.timeline)).toContain("2026-12-24 10:00 UTC  Opened: Orders DB down");

    // A person moves it on; the resolution and postmortem arrive later and do not undo that.
    await kernel.store.table("incident").update(id, { status: "contained", description: "Edited by hand" });
    const again = await post(await systemToken("incident:write"), {
      ...rec,
      resolvedAt: "2026-12-24T10:47:00Z",
      postmortem: "## Root cause\nDisk full",
    });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ id, created: false });
    expect(await kernel.store.table("incident").get(id)).toMatchObject({
      status: "resolved",
      description: "Edited by hand",
      lessons_learned: "## Root cause\nDisk full",
    });
    expect(await kernel.store.table("incident").count({ source_ref: "inc-1" })).toBe(1);
  });
});

describe("services from Atrium", () => {
  it("takes the inventory from every provider, and sends notifications and events to Atrium", async () => {
    const calls: { url: string; body?: unknown }[] = [];
    const fake = (async (input: URL | string, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const json = (v: unknown) =>
        new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });
      if (url.includes("/api/broker/providers"))
        return json({
          providers: [
            {
              id: "archlens",
              name: "archlens",
              baseUrl: "https://arch.example.com",
              href: "/api/atrium/sbom",
              scope: "inventory:read",
            },
          ],
        });
      if (url.endsWith("/api/broker/token"))
        return json({
          access_token: "t",
          expires_in: 300,
          provider: {
            id: "archlens",
            name: "archlens",
            baseUrl: "https://arch.example.com",
            href: "/api/atrium/sbom",
            scope: "inventory:read",
          },
        });
      if (url === "https://arch.example.com/api/atrium/sbom")
        return json({
          bomFormat: "CycloneDX",
          specVersion: "1.6",
          components: [{ type: "library", name: "openssl", version: "3.0.1" }],
        });
      if (url.endsWith("/api/capabilities/notify")) return json({ accepted: true, id: "n1" });
      if (url.endsWith("/api/events")) return json({ id: "ev1" });
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;
    const s = atriumServices(readConfig(env), { fetch: fake });
    const inv = await s.sbomSource!.fetch();
    expect(inv.errors).toEqual([]);
    expect(inv.sboms).toEqual([
      { id: "archlens", name: "archlens", sbom: expect.objectContaining({ bomFormat: "CycloneDX" }) },
    ]);

    await s.notifier!.notify({
      title: "1 known exploited vulnerability needs action",
      lines: ["CVE-1 in openssl"],
      severity: "critical",
      href: "/vulnerabilities/1",
    });
    expect(calls.find((c) => c.url.endsWith("/api/capabilities/notify"))!.body).toMatchObject({
      severity: "critical",
      link: "/vulnerabilities/1",
      body: "CVE-1 in openssl",
    });

    await s.events!.emit("cve.matched", { cve: "CVE-1" }, { id: "f1:new", subject: "CVE-1" });
    expect(calls.find((c) => c.url.endsWith("/api/events"))!.body).toEqual({
      type: "fathom.cve.matched@1",
      data: { cve: "CVE-1" },
      id: "f1:new",
      subject: "CVE-1",
    });

    expect(
      atriumServices(readConfig({ ...env, ARCHLENS_URL: "https://arch.example.com" })).sbomSource,
    ).toBeUndefined();
  });

  it("fans out to every notifier and fails only when all fail", async () => {
    const ok = { channels: async () => ["a"], notify: async () => undefined };
    const bad = { channels: async () => ["b"], notify: async () => Promise.reject(new Error("down")) };
    const n = { title: "t", lines: [], severity: "info" as const };
    await expect(new FanOutNotifier([ok, bad]).notify(n)).resolves.toBeUndefined();
    await expect(new FanOutNotifier([bad, bad]).notify(n)).rejects.toThrow("down");
    expect(await new FanOutNotifier([ok, bad]).channels()).toEqual(["a", "b"]);
  });
});

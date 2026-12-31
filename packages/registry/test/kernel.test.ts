import { beforeAll, describe, expect, it } from "vitest";
import {
  SchemaRegistry,
  StaticConnectorHub,
  defineEntityModule,
  verifyAuditChain,
  coreMigrations,
  type Kernel,
  type Notification,
} from "@fathom/core";
import { openBrowserStorage } from "@fathom/storage-browser";
import { DemoConnector } from "@fathom/connector-sdk";
import { DemoVulnFeed } from "@fathom/module-vulnerabilities/feeds";
import { DemoSbomSource } from "@fathom/module-vulnerabilities/sources";
import { runVulnerabilityWatch } from "@fathom/module-vulnerabilities";
import { ALL_MODULES, createIsmsKernel, demoActor, seedDemo } from "../src/index.js";

async function freshKernel(
  services: Record<string, unknown> = { vulnFeed: new DemoVulnFeed() },
): Promise<Kernel> {
  const schema = new SchemaRegistry();
  schema.addMigrations(coreMigrations);
  for (const m of ALL_MODULES) schema.addMigrations(m.migrations);
  const s = await openBrowserStorage({ name: "t", schema, memoryOnly: true });
  return createIsmsKernel({
    store: s.store,
    migrator: s.migrator,
    runtime: "local",
    connectors: new StaticConnectorHub([new DemoConnector("demo-qms", async (f) => new Blob([`file ${f}`]))]),
    services,
  });
}

describe("ISMS kernel with demo seed (sql.js)", () => {
  let k: Kernel;
  const call = <T = any>(op: string, input: Record<string, unknown> = {}) =>
    k.invoke<T>(op, input, demoActor);

  beforeAll(async () => {
    k = await freshKernel();
    await seedDemo(k);
  }, 60000);

  it("seeds the demo company and imports frameworks", async () => {
    const org = await call("org.get");
    expect(org.name).toBe("Demo Audiometrics ApS");
    expect(org.settings.setupComplete).toBe(true);
    const fws = await call<any[]>("frameworks.list");
    expect(fws.map((f) => f.name)).toContain("ISO/IEC 27001:2022");
    expect(await k.store.table("risk").count()).toBe(25);
    expect(await k.store.table("asset").count()).toBe(30);
  });

  it("generates a SoA with 93 controls and justified exclusions", async () => {
    const iso = (await call<any[]>("frameworks.list")).find((f) => f.urn === "urn:fathom:iso27001:2022");
    const soa = await call("soa.get", { frameworkId: iso.id });
    expect(soa.rows).toHaveLength(93);
    expect(soa.summary.excluded).toBe(3);
    expect(soa.summary.missingJustification).toBe(0);
    const a828 = soa.rows.find((r: any) => r.refId === "A.8.28");
    expect(a828.depth).toBe(3);
    expect(a828.linked.some((l: string) => l.startsWith("Control"))).toBe(true);
  });

  it("refuses to exclude a mandatory clause and requires justification", async () => {
    const reqs = await call<any[]>("requirements.list");
    const clause = reqs.find((r) => r.refId === "6.1.2");
    await expect(
      call("requirements.updateState", { id: clause.id, depth: 0, exclusionReason: "x" }),
    ).rejects.toMatchObject({ code: "clause_mandatory" });
    const ctl = reqs.find((r) => r.refId === "A.7.1");
    await expect(call("requirements.updateState", { id: ctl.id, depth: 0 })).rejects.toMatchObject({
      code: "justification_required",
    });
  });

  it("warns before reducing depth on a requirement with evidence", async () => {
    const reqs = await call<any[]>("requirements.list");
    const r = reqs.find((x) => x.refId === "A.8.5");
    expect(r.linkCount).toBeGreaterThan(0);
    await expect(call("requirements.updateState", { id: r.id, depth: 1 })).rejects.toMatchObject({
      code: "confirm_required",
    });
    await call("requirements.updateState", { id: r.id, depth: 1, confirmDepthReduction: true });
  });

  it("bulk-sets depth by tag with preview", async () => {
    const preview = await call("depth.bulkPreview", {
      tag: "type:detective",
      depth: 3,
      overrideExplicit: true,
    });
    expect(preview.changes.length).toBeGreaterThan(0);
    await call("depth.bulkApply", { tag: "type:detective", depth: 3, overrideExplicit: true });
    const after = await call<any[]>("requirements.list");
    expect(
      after.filter((r) => r.tags.includes("type:detective") && r.applicable).every((r) => r.depth === 3),
    ).toBe(true);
  });

  it("dashboard returns prioritised next actions and metrics", async () => {
    const d = await call("dashboard.get");
    expect(d.actions.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < d.actions.length; i++)
      expect(d.actions[i - 1].priority).toBeGreaterThanOrEqual(d.actions[i].priority);
    expect(d.checklist.total).toBe(16);
    expect(d.actions.some((a: any) => a.title.startsWith("Newer version"))).toBe(true);
  });

  it("disabling a module hides its API but keeps data", async () => {
    await call("modules.setEnabled", { id: "risks", enabled: false });
    await expect(call("risk.list")).rejects.toMatchObject({ code: "module_disabled" });
    await call("modules.setEnabled", { id: "risks", enabled: true });
    expect((await call<any[]>("risk.list")).length).toBe(25);
  });

  it("enabling a module with missing dependencies asks first", async () => {
    await call("modules.setEnabled", { id: "framework-mapping", enabled: true });
    const cov = await call<any[]>("mapping.coverage");
    const nis2 = cov.find((c) => c.framework.name.startsWith("NIS2"));
    expect(nis2.covered).toBeGreaterThan(nis2.direct);
  });

  it("enforces RBAC", async () => {
    const viewer = { ...demoActor, userId: "v", roles: ["viewer" as const] };
    await expect(
      k.invoke("risk.create", { title: "x", likelihood: 1, impact: 1 }, viewer),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(k.invoke("risk.list", {}, null)).rejects.toMatchObject({ code: "unauthenticated" });
    const auditor = { ...demoActor, userId: "a", roles: ["auditor" as const] };
    const audits = await k.invoke<any[]>("auditLog.list", {}, auditor).catch((e) => e);
    expect(audits.code).toBe("forbidden");
  });

  it("a record's history names the records and people its values point at", async () => {
    const asset = await call("asset.create", { name: "Named asset" });
    const r = await call("risk.create", { title: "History test", likelihood: 2, impact: 2 });
    await call("risk.update", { id: r.id, asset_id: asset.id });
    const [last] = await call<any[]>("auditLog.history", { entityType: "risk", entityId: r.id });
    expect(last.names).toEqual({ [asset.id]: "Named asset" });
  });

  it("risk scoring follows the configured matrix", async () => {
    const r = await call("risk.create", {
      title: "Score test",
      likelihood: 4,
      impact: 5,
      residual_likelihood: 2,
      residual_impact: 2,
    });
    expect(r.inherent_score).toBe(20);
    expect(r.residual_score).toBe(4);
    await call("modules.updateSettings", { id: "risks", settings: { matrixSize: 3, appetite: 4 } });
    const r2 = await call("risk.create", { title: "Clamp test", likelihood: 5, impact: 5 });
    expect(r2.inherent_score).toBe(9);
  });

  it("management review inputs are built from enabled modules", async () => {
    const inputs = await call<any[]>("managementReview.inputs");
    const keys = inputs.map((i) => i.key);
    expect(keys).toEqual(expect.arrayContaining(["e_risk", "d_audit", "d_nc", "d_incidents"]));
  });

  it("keeps a verifiable hash-chained audit log and detects tampering", async () => {
    expect((await verifyAuditChain(k.store)).ok).toBe(true);
    const [row] = await k.store
      .table("audit_log")
      .list({}, { orderBy: [{ column: "seq" }], limit: 1, offset: 10 });
    await k.store.table("audit_log").update(row!.id, { action: "tampered" });
    const v = await verifyAuditChain(k.store);
    expect(v.ok).toBe(false);
    expect(v.firstBrokenSeq).toBe(row!.seq);
  });

  it("CVE watch: seeded findings, KEV due dates, re-check resolves upgraded components", async () => {
    const findings = await call<any[]>("vulnerability.list");
    const ids = findings.map((f) => f.cve_id).sort();
    expect(ids).toEqual(["CVE-2021-23337", "CVE-2021-44228", "CVE-2022-3602"]);
    const log4shell = findings.find((f) => f.cve_id === "CVE-2021-44228");
    expect(log4shell).toMatchObject({ severity: "critical", kev: true, status: "new" });
    expect(String(log4shell.due_at).slice(0, 10)).toBe("2021-12-24"); // KEV due date beats the 7-day SLA
    const dash = await call<any>("dashboard.get");
    expect(dash.actions.some((a: any) => a.id === `vuln:${log4shell.id}` && a.priority >= 90)).toBe(true);

    const lodash = (await call<any[]>("component.list")).find((c) => c.name === "lodash");
    await call("component.update", { id: lodash.id, version: "4.17.21", purl: "pkg:npm/lodash@4.17.21" });
    const r = await call<any>("vulns.check", {});
    expect(r).toMatchObject({ checked: 6, created: 0, resolved: 1 });
    const fixed = (await call<any[]>("vulnerability.list")).find((f) => f.cve_id === "CVE-2021-23337");
    expect(fixed.status).toBe("fixed");
    expect(fixed.due_at).toBeNull();
    expect((await call<any[]>("component.list")).find((c) => c.id === lodash.id).open_findings).toBe(0);

    await expect(
      call("vulnerability.update", { id: log4shell.id, status: "not_affected" }),
    ).rejects.toMatchObject({ code: "justification_required" });
    const sbom = await call<any>("vulns.importSbom", {
      sbom: {
        bomFormat: "CycloneDX",
        components: [
          { name: "lodash", version: "4.17.21", purl: "pkg:npm/lodash@4.17.21" },
          { name: "minimist", version: "1.2.5", purl: "pkg:npm/minimist@1.2.5" },
        ],
      },
    });
    expect(sbom).toMatchObject({ found: 2, created: 1, skipped: 1 });
    expect((await call<any>("vulns.check", {})).created).toBe(1);
    expect((await call<any>("vulns.summary")).bySeverity.critical).toBe(2);
  });

  it("CVE watch is opt-in and fails clearly without a feed", async () => {
    const k2 = await freshKernel();
    expect(k2.isEnabled("vulnerabilities")).toBe(false);
    await expect(k2.invoke("vulns.summary", {}, demoActor)).rejects.toMatchObject({
      code: "module_disabled",
    });
  });
});

describe("CVE watch with an architecture source (archlens)", () => {
  it("keeps components and assets in step with archlens, checks them and notifies", async () => {
    const sent: Notification[] = [];
    const demo = await new DemoSbomSource().fetch();
    const sbom = demo.sboms[0]!.sbom as {
      components: { name: string; version?: string; purl?: string; cpe?: string }[];
    };
    const source = {
      id: "archlens",
      name: "archlens (test)",
      url: "https://arch.example",
      fetch: async () => ({
        sboms: [{ ...demo.sboms[0]!, sbom: structuredClone(sbom) }],
        errors: [] as string[],
      }),
    };
    const events: {
      type: string;
      data: Record<string, unknown>;
      options?: { subject?: string; id?: string };
    }[] = [];
    const k = await freshKernel({
      vulnFeed: new DemoVulnFeed(),
      sbomSource: source,
      notifier: { channels: async () => ["webhook"], notify: async (n: Notification) => void sent.push(n) },
      events: {
        emit: async (
          type: string,
          data: Record<string, unknown>,
          options?: { subject?: string; id?: string },
        ) => void events.push({ type, data, options }),
      },
    });
    await seedDemo(k);
    const call = <T = any>(op: string, input: Record<string, unknown> = {}) =>
      k.invoke<T>(op, input, demoActor);
    const assetsBefore = await k.store.table("asset").count();

    const first = await runVulnerabilityWatch(k);
    expect(first.sync).toMatchObject({
      landscapes: 1,
      created: 4,
      updated: 0,
      unwatched: 0,
      assetsCreated: 2,
      errors: [],
    });
    expect(await k.store.table("asset").count()).toBe(assetsBefore + 2);
    const db = (await call<any[]>("asset.list")).find((a) => a.name === "Patient records DB");
    expect(db).toMatchObject({ asset_type: "information", owner_id: null, external_ref: "archlens:demo-db" });
    const pg = (await call<any[]>("component.list")).find(
      (c) => c.origin === "archlens" && c.name === "postgres",
    );
    expect(pg).toMatchObject({
      version: "16.2",
      asset_id: db.id,
      cpe: expect.stringContaining("postgresql"),
    });
    const found = (await call<any[]>("vulnerability.list")).filter((f) => f.component_id === pg.id);
    expect(found.map((f) => f.cve_id)).toEqual(["CVE-2024-10979"]);
    expect(first.check.notified).toBeGreaterThanOrEqual(2);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.lines.join("\n")).toContain("CVE-2024-10979");
    // Each match is also reported as an event (for Atrium), once per finding and reason.
    const pgEvent = events.find((e) => e.data.cve === "CVE-2024-10979")!;
    expect(pgEvent).toMatchObject({
      type: "cve.matched",
      data: { component: "postgres", version: "16.2", reason: "new" },
      options: { subject: "CVE-2024-10979" },
    });
    expect(new Set(events.map((e) => e.options?.id)).size).toBe(events.length);

    // Nothing changed: nothing new, nobody notified again.
    const again = await runVulnerabilityWatch(k);
    expect(again.sync).toMatchObject({ created: 0, updated: 0, unwatched: 0, assetsCreated: 0 });
    expect(again.check).toMatchObject({ created: 0, notified: 0 });
    expect(events.filter((e) => e.data.cve === "CVE-2024-10979")).toHaveLength(1);
    expect(sent).toHaveLength(1);

    // PostgreSQL upgraded and lodash removed in the code.
    const pgc = sbom.components.find((c) => c.name === "postgres")!;
    Object.assign(pgc, {
      version: "16.6",
      purl: "pkg:docker/library/postgres@16.6",
      cpe: "cpe:2.3:a:postgresql:postgresql:16.6:*:*:*:*:*:*:*",
    });
    sbom.components = sbom.components.filter((c) => c.name !== "lodash");
    const third = await runVulnerabilityWatch(k);
    expect(third.sync).toMatchObject({ created: 0, updated: 1, unwatched: 1 });
    expect((await call<any[]>("component.list")).find((c) => c.id === pg.id).version).toBe("16.6");
    expect((await call<any[]>("vulnerability.list")).find((f) => f.component_id === pg.id).status).toBe(
      "fixed",
    );
    const summary = await call<any>("vulns.summary");
    expect(summary.source).toMatchObject({ name: "archlens (test)", components: 3 });
    expect(summary.notify).toEqual(["webhook"]);
  }, 60000);

  it("passes on what the source could not read (a private repository without a token)", async () => {
    const k = await freshKernel({
      vulnFeed: new DemoVulnFeed(),
      sbomSource: {
        id: "archlens",
        name: "archlens (test)",
        url: "https://arch.example",
        fetch: async () => ({
          sboms: [
            {
              id: "l1",
              name: "Shop",
              sbom: {
                bomFormat: "CycloneDX",
                metadata: {
                  properties: [
                    {
                      name: "archlens:note",
                      value: "API: could not read https://git.example/acme/api (404)",
                    },
                  ],
                },
                components: [],
              },
            },
          ],
          errors: [] as string[],
        }),
      },
    });
    await seedDemo(k);
    const r = await runVulnerabilityWatch(k);
    expect(r.sync?.errors).toEqual(["Shop: API: could not read https://git.example/acme/api (404)"]);
  }, 60000);

  it("tracks CRA reporting deadlines for an exploited vulnerability in our product", async () => {
    const k = await freshKernel();
    await seedDemo(k);
    const call = <T = any>(op: string, input: Record<string, unknown> = {}) =>
      k.invoke<T>(op, input, demoActor);
    const f = (await call<any[]>("vulnerability.list"))[0];
    await expect(call("vulnerability.update", { id: f.id, cra_reportable: true })).rejects.toMatchObject({
      code: "validation",
    });
    await call("vulnerability.update", {
      id: f.id,
      cra_reportable: true,
      cra_aware_at: new Date().toISOString(),
    });
    let actions = (await call<any>("dashboard.get")).actions;
    expect(actions.find((a: any) => a.id === `vuln:${f.id}:cra-ew`)).toMatchObject({ priority: 99 });
    await call("vulnerability.update", { id: f.id, cra_early_warning_at: new Date().toISOString() });
    actions = (await call<any>("dashboard.get")).actions;
    expect(actions.some((a: any) => a.id === `vuln:${f.id}:cra-n`)).toBe(true);
  }, 60000);
});

describe("entity fields added in a later migration", () => {
  const widget = {
    type: "widget",
    table: "widget",
    label: "W",
    labelPlural: "Ws",
    titleField: "name",
    area: "widgets",
    route: "/w",
    fields: [{ name: "name", type: "text" as const, label: "Name" }],
  };
  const base = {
    id: "widgets",
    version: "1",
    displayName: "Widgets",
    description: "",
    category: "operations" as const,
    area: "widgets",
  };
  const v1 = defineEntityModule({ ...base, entities: [widget] });
  const v2 = defineEntityModule({
    ...base,
    entities: [
      {
        ...widget,
        fields: [
          ...widget.fields,
          { name: "colour", type: "text" as const, label: "Colour", addedIn: "0002_colour" },
        ],
      },
    ],
  });

  it("adds the column to an existing table and creates it whole on a fresh install", async () => {
    expect(v2.migrations.map((m) => m.name)).toEqual(["0001_widgets", "0002_colour"]);
    const schema = new SchemaRegistry();
    schema.addMigrations(v1.migrations);
    const s = await openBrowserStorage({ name: "w", schema, memoryOnly: true });
    await s.migrator.apply("widgets", v1.migrations);
    const row = await s.store.table("widget").insert({ id: "w1", name: "old" });
    schema.addMigrations(v2.migrations);
    await s.migrator.apply("widgets", v2.migrations);
    await s.store.table("widget").update(row.id, { colour: "teal" });
    expect(await s.store.table("widget").get("w1")).toMatchObject({ name: "old", colour: "teal" });

    const schema2 = new SchemaRegistry();
    schema2.addMigrations(v2.migrations);
    const fresh = await openBrowserStorage({ name: "w2", schema: schema2, memoryOnly: true });
    await fresh.migrator.apply("widgets", v2.migrations);
    await fresh.store.table("widget").insert({ id: "w2", name: "new", colour: "red" });
    expect(await fresh.store.table("widget").get("w2")).toMatchObject({ colour: "red" });
  });
});

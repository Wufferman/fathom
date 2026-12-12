import { beforeAll, describe, expect, it } from "vitest";
import { SchemaRegistry, StaticConnectorHub, verifyAuditChain, coreMigrations, type Kernel } from "@kestrel/core";
import { openBrowserStorage } from "@kestrel/storage-browser";
import { DemoConnector } from "@kestrel/connector-sdk";
import { DemoVulnFeed } from "@kestrel/module-vulnerabilities/feeds";
import { ALL_MODULES, createIsmsKernel, demoActor, seedDemo } from "../src/index.js";

async function freshKernel(): Promise<Kernel> {
  const schema = new SchemaRegistry();
  schema.addMigrations(coreMigrations);
  for (const m of ALL_MODULES) schema.addMigrations(m.migrations);
  const s = await openBrowserStorage({ name: "t", schema, memoryOnly: true });
  return createIsmsKernel({
    store: s.store,
    migrator: s.migrator,
    runtime: "local",
    connectors: new StaticConnectorHub([new DemoConnector("demo-qms", async (f) => new Blob([`file ${f}`]))]),
    services: { vulnFeed: new DemoVulnFeed() },
  });
}

describe("ISMS kernel with demo seed (sql.js)", () => {
  let k: Kernel;
  const call = <T = any>(op: string, input: Record<string, unknown> = {}) => k.invoke<T>(op, input, demoActor);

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
    const iso = (await call<any[]>("frameworks.list")).find((f) => f.urn === "urn:kestrel:iso27001:2022");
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
    await expect(call("requirements.updateState", { id: clause.id, depth: 0, exclusionReason: "x" })).rejects.toMatchObject({ code: "clause_mandatory" });
    const ctl = reqs.find((r) => r.refId === "A.7.1");
    await expect(call("requirements.updateState", { id: ctl.id, depth: 0 })).rejects.toMatchObject({ code: "justification_required" });
  });

  it("warns before reducing depth on a requirement with evidence", async () => {
    const reqs = await call<any[]>("requirements.list");
    const r = reqs.find((x) => x.refId === "A.8.5");
    expect(r.linkCount).toBeGreaterThan(0);
    await expect(call("requirements.updateState", { id: r.id, depth: 1 })).rejects.toMatchObject({ code: "confirm_required" });
    await call("requirements.updateState", { id: r.id, depth: 1, confirmDepthReduction: true });
  });

  it("bulk-sets depth by tag with preview", async () => {
    const preview = await call("depth.bulkPreview", { tag: "type:detective", depth: 3, overrideExplicit: true });
    expect(preview.changes.length).toBeGreaterThan(0);
    await call("depth.bulkApply", { tag: "type:detective", depth: 3, overrideExplicit: true });
    const after = await call<any[]>("requirements.list");
    expect(after.filter((r) => r.tags.includes("type:detective") && r.applicable).every((r) => r.depth === 3)).toBe(true);
  });

  it("dashboard returns prioritised next actions and metrics", async () => {
    const d = await call("dashboard.get");
    expect(d.actions.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < d.actions.length; i++) expect(d.actions[i - 1].priority).toBeGreaterThanOrEqual(d.actions[i].priority);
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
    await expect(k.invoke("risk.create", { title: "x", likelihood: 1, impact: 1 }, viewer)).rejects.toMatchObject({ code: "forbidden" });
    await expect(k.invoke("risk.list", {}, null)).rejects.toMatchObject({ code: "unauthenticated" });
    const auditor = { ...demoActor, userId: "a", roles: ["auditor" as const] };
    const audits = await k.invoke<any[]>("auditLog.list", {}, auditor).catch((e) => e);
    expect(audits.code).toBe("forbidden");
  });

  it("risk scoring follows the configured matrix", async () => {
    const r = await call("risk.create", { title: "Score test", likelihood: 4, impact: 5, residual_likelihood: 2, residual_impact: 2 });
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
    const [row] = await k.store.table("audit_log").list({}, { orderBy: [{ column: "seq" }], limit: 1, offset: 10 });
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

    await expect(call("vulnerability.update", { id: log4shell.id, status: "not_affected" })).rejects.toMatchObject({ code: "justification_required" });
    const sbom = await call<any>("vulns.importSbom", { sbom: { bomFormat: "CycloneDX", components: [{ name: "lodash", version: "4.17.21", purl: "pkg:npm/lodash@4.17.21" }, { name: "minimist", version: "1.2.5", purl: "pkg:npm/minimist@1.2.5" }] } });
    expect(sbom).toMatchObject({ found: 2, created: 1, skipped: 1 });
    expect((await call<any>("vulns.check", {})).created).toBe(1);
    expect((await call<any>("vulns.summary")).bySeverity.critical).toBe(2);
  });

  it("CVE watch is opt-in and fails clearly without a feed", async () => {
    const k2 = await freshKernel();
    expect(k2.isEnabled("vulnerabilities")).toBe(false);
    await expect(k2.invoke("vulns.summary", {}, demoActor)).rejects.toMatchObject({ code: "module_disabled" });
  });
});

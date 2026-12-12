import { z } from "zod";
import { AppError, defineEntityModule, defineOp, nowIso, type EntityDef, type OpContext, type Row } from "@kestrel/core";
import type { Advisory, FeedComponent, KevEntry, VulnFeed } from "./feeds.js";

export * from "./feeds.js";
export * from "./cvss.js";

export const ECOSYSTEMS = ["npm", "pypi", "maven", "nuget", "go", "cargo", "packagist", "rubygems", "debian", "alpine", "ubuntu", "other"] as const;
export const OPEN_STATUSES = ["new", "triage", "mitigating"];
const SEVERITIES = ["critical", "high", "medium", "low", "unknown"] as const;

export const vulnSettings = z.object({
  slaCriticalDays: z.number().int().min(1).max(365).default(7).describe("Fix within (days): critical"),
  slaHighDays: z.number().int().min(1).max(365).default(30).describe("Fix within (days): high"),
  slaMediumDays: z.number().int().min(1).max(365).default(90).describe("Fix within (days): medium"),
  slaLowDays: z.number().int().min(1).max(730).default(180).describe("Fix within (days): low / unknown"),
  kevOverrides: z.boolean().default(true).describe("Use the CISA KEV due date when it is earlier"),
});
export type VulnSettings = z.infer<typeof vulnSettings>;
const settings = async (ctx: OpContext) => vulnSettings.parse(await ctx.moduleSettings("vulnerabilities"));

export const componentEntity: EntityDef = {
  type: "component",
  table: "vuln_component",
  label: "Component",
  labelPlural: "Components",
  titleField: "name",
  area: "vulnerabilities",
  route: "/vulnerabilities/components",
  sort: { column: "name" },
  fields: [
    { name: "name", type: "text", label: "Component", required: true, list: true, help: "Package name, e.g. lodash or org.apache.logging.log4j:log4j-core" },
    { name: "ecosystem", type: "enum", label: "Ecosystem", options: [...ECOSYSTEMS], list: true, default: "npm" },
    { name: "version", type: "text", label: "Version", list: true },
    { name: "purl", type: "text", label: "Package URL (purl)", help: "Optional. e.g. pkg:npm/lodash@4.17.20 — takes precedence over name/ecosystem/version.", minExperience: "standard" },
    { name: "asset_id", type: "ref", ref: "asset", label: "Asset", list: true },
    { name: "owner_id", type: "user", label: "Owner" },
    { name: "watched", type: "bool", label: "Watch for vulnerabilities", default: true },
    { name: "notes", type: "longtext", label: "Notes" },
  ],
  computedColumns: [
    { name: "open_findings", type: "int", label: "Open", list: true },
    { name: "last_checked_at", type: "timestamp", label: "Last checked", list: true },
  ],
};

export const findingEntity: EntityDef = {
  type: "vulnerability",
  table: "vuln_finding",
  label: "Vulnerability",
  labelPlural: "Vulnerabilities",
  titleField: "title",
  area: "vulnerabilities",
  route: "/vulnerabilities",
  sort: { column: "due_at", direction: "asc" },
  fields: [
    { name: "title", type: "text", label: "Vulnerability", required: true, list: true },
    { name: "cve_id", type: "text", label: "CVE / advisory", list: true },
    { name: "component_id", type: "ref", ref: "component", label: "Component", list: true },
    { name: "severity", type: "enum", label: "Severity", options: [...SEVERITIES], list: true, default: "unknown" },
    { name: "cvss", type: "number", label: "CVSS score", min: 0, max: 10, minExperience: "standard" },
    { name: "kev", type: "bool", label: "Known exploited (CISA KEV)", list: true, default: false },
    { name: "status", type: "enum", label: "Status", options: ["new", "triage", "mitigating", "not_affected", "risk_accepted", "fixed"], list: true, default: "new" },
    { name: "owner_id", type: "user", label: "Owner" },
    { name: "fixed_version", type: "text", label: "Fixed in version" },
    { name: "justification", type: "longtext", label: "Justification / analysis", help: "Required when marking as not affected or accepting the risk." },
    { name: "first_seen_at", type: "date", label: "First seen", minExperience: "standard" },
    { name: "kev_due_at", type: "date", label: "KEV due date", minExperience: "expert" },
    { name: "advisory_id", type: "text", label: "Advisory id", minExperience: "expert" },
    { name: "url", type: "text", label: "Reference URL", minExperience: "standard" },
  ],
  computedColumns: [{ name: "due_at", type: "timestamp", label: "Fix by", list: true }],
  async compute(row, ctx) {
    if (!OPEN_STATUSES.includes(String(row.status ?? "new"))) return { due_at: null };
    const s = await settings(ctx);
    const days = { critical: s.slaCriticalDays, high: s.slaHighDays, medium: s.slaMediumDays }[String(row.severity)] ?? s.slaLowDays;
    const base = Date.parse(String(row.first_seen_at ?? row.created_at ?? nowIso()));
    let due = (Number.isNaN(base) ? Date.now() : base) + days * 864e5;
    if (s.kevOverrides && row.kev && row.kev_due_at) due = Math.min(due, Date.parse(String(row.kev_due_at)));
    return { due_at: new Date(due).toISOString() };
  },
  validate(row) {
    if ((row.status === "not_affected" || row.status === "risk_accepted") && !String(row.justification ?? "").trim())
      throw new AppError("justification_required", "A justification is required for this status", 400);
    if (row.url && !/^https?:\/\//i.test(String(row.url))) throw new AppError("validation", "Reference URL must be http(s)", 400);
  },
};

const advisorySchema = z.object({
  advisoryId: z.string(),
  cveId: z.string(),
  summary: z.string(),
  severity: z.enum(SEVERITIES),
  cvss: z.number().nullable(),
  publishedAt: z.string().nullable(),
  fixedVersion: z.string().nullable(),
  url: z.string().nullable(),
});

function feedComponent(r: Row): FeedComponent {
  return { id: r.id, ecosystem: (r.ecosystem as string) ?? null, name: String(r.name), version: (r.version as string) || null, purl: (r.purl as string) || null };
}

/** Apply feed results in one transaction: create new findings, update known ones, close those no longer reported. */
async function applyResults(ctx: OpContext, i: { feed: string; checked: string[]; results: Record<string, Advisory[]>; kev: Record<string, { dueDate: string | null }> }) {
  const comps = ctx.store.table("vuln_component");
  const findings = ctx.store.table("vuln_finding");
  const now = nowIso();
  let created = 0, updated = 0, resolved = 0;
  for (const cid of i.checked) {
    const comp = await comps.get(cid);
    if (!comp) continue;
    const existing = await findings.list({ component_id: cid });
    const seen = new Set<string>();
    for (const a of i.results[cid] ?? []) {
      seen.add(a.cveId);
      const kev = i.kev[a.cveId];
      const prev = existing.find((f) => f.cve_id === a.cveId);
      const data = { severity: a.severity, cvss: a.cvss, kev: !!kev, kev_due_at: kev?.dueDate ? new Date(kev.dueDate).toISOString() : null, fixed_version: a.fixedVersion, advisory_id: a.advisoryId, url: a.url };
      if (!prev) {
        await ctx.call("vulnerability.create", {
          ...data,
          title: `${a.cveId} in ${String(comp.name)}${comp.version ? ` ${String(comp.version)}` : ""}${a.summary ? ` — ${a.summary}` : ""}`.slice(0, 250),
          cve_id: a.cveId,
          component_id: cid,
          status: "new",
          owner_id: comp.owner_id ?? null,
          first_seen_at: now,
        });
        created++;
      } else {
        const patch: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(data)) if ((prev[k] ?? null) !== v && !(k === "kev" && Boolean(prev[k]) === v)) patch[k] = v;
        if (prev.status === "fixed") Object.assign(patch, { status: "new", justification: `Reported again by ${i.feed} on ${now.slice(0, 10)}.` });
        if (Object.keys(patch).length) {
          await ctx.call("vulnerability.update", { id: prev.id, ...patch });
          updated++;
        }
      }
    }
    for (const f of existing)
      if (OPEN_STATUSES.includes(String(f.status)) && f.cve_id && !seen.has(String(f.cve_id)) && f.advisory_id) {
        await ctx.call("vulnerability.update", { id: f.id, status: "fixed", justification: `No longer reported by ${i.feed} for ${String(comp.name)} ${String(comp.version ?? "")} (${now.slice(0, 10)}).` });
        resolved++;
      }
    const open = (await findings.list({ component_id: cid })).filter((f) => OPEN_STATUSES.includes(String(f.status))).length;
    await comps.update(cid, { last_checked_at: now, open_findings: open });
  }
  // KEV enrichment for manually entered findings
  for (const f of await findings.list({ kev: false }))
    if (f.cve_id && i.kev[String(f.cve_id)]) {
      await ctx.call("vulnerability.update", { id: f.id, kev: true, kev_due_at: i.kev[String(f.cve_id)]!.dueDate ? new Date(i.kev[String(f.cve_id)]!.dueDate!).toISOString() : null });
      updated++;
    }
  await ctx.audit("vulnerabilities.check", "component", null, { feed: i.feed, checked: i.checked.length, created, updated, resolved });
  return { checked: i.checked.length, created, updated, resolved };
}

/** Extract components from a CycloneDX (JSON) or SPDX (JSON) SBOM. */
export function componentsFromSbom(sbom: unknown): { name: string; version: string | null; purl: string | null; ecosystem: string }[] {
  const out: { name: string; version: string | null; purl: string | null; ecosystem: string }[] = [];
  const eco = (purl: string | null) => {
    const t = purl ? /^pkg:([^/]+)\//.exec(purl)?.[1] : null;
    const map: Record<string, string> = { npm: "npm", pypi: "pypi", maven: "maven", nuget: "nuget", golang: "go", cargo: "cargo", composer: "packagist", gem: "rubygems", deb: "debian", apk: "alpine" };
    return (t && map[t]) || "other";
  };
  const s = sbom as { bomFormat?: string; components?: unknown[]; spdxVersion?: string; packages?: unknown[] };
  if (s?.bomFormat === "CycloneDX") {
    const walk = (list: unknown[] | undefined) => {
      for (const c of (list ?? []) as { name?: string; group?: string; version?: string; purl?: string; components?: unknown[] }[]) {
        if (c.name) out.push({ name: c.group ? `${c.group}:${c.name}` : c.name, version: c.version ?? null, purl: c.purl ?? null, ecosystem: eco(c.purl ?? null) });
        walk(c.components);
      }
    };
    walk(s.components);
  } else if (s?.spdxVersion) {
    for (const p of (s.packages ?? []) as { name?: string; versionInfo?: string; externalRefs?: { referenceType?: string; referenceLocator?: string }[] }[]) {
      if (!p.name) continue;
      const purl = p.externalRefs?.find((r) => r.referenceType === "purl")?.referenceLocator ?? null;
      out.push({ name: p.name, version: p.versionInfo ?? null, purl, ecosystem: eco(purl) });
    }
  } else throw new AppError("unsupported_sbom", "Unsupported SBOM: expected CycloneDX JSON or SPDX JSON", 400);
  return out;
}

export const vulnerabilitiesModule = defineEntityModule({
  id: "vulnerabilities",
  version: "0.1.0",
  displayName: "CVE watch",
  description: "Watches software components (manual or SBOM import) for published vulnerabilities (OSV.dev, CISA KEV) with fix-by dates (A.8.8).",
  category: "operations",
  area: "vulnerabilities",
  defaultEnabled: false,
  dependsOn: [{ id: "assets", optional: true }],
  settingsSchema: vulnSettings,
  entities: [componentEntity, findingEntity],
  ops: [
    defineOp({
      name: "vulns.check",
      method: "POST",
      path: "/vulnerabilities/check",
      permission: "vulnerabilities.write",
      mutates: false, // network I/O happens outside the transaction; results are applied in vulns.applyResults
      input: z.object({ componentId: z.string().optional() }),
      async handler(ctx, { componentId }) {
        const feed = ctx.kernel.service<VulnFeed>("vulnFeed");
        if (!feed) throw new AppError("feed_unavailable", "No vulnerability feed is configured for this installation", 503);
        const rows = componentId ? [await ctx.store.table("vuln_component").get(componentId)].filter((r): r is Row => !!r) : await ctx.store.table("vuln_component").list({ watched: true });
        const comps = rows.map(feedComponent);
        const results = await feed.query(comps);
        let kev = new Map<string, KevEntry>();
        if (feed.knownExploited) kev = await feed.knownExploited().catch(() => new Map());
        const ids = new Set([...results.values()].flat().map((a) => a.cveId));
        for (const f of await ctx.store.table("vuln_finding").list()) if (f.cve_id) ids.add(String(f.cve_id));
        const kevSubset: Record<string, { dueDate: string | null }> = {};
        for (const id of ids) { const e = kev.get(id); if (e) kevSubset[id] = { dueDate: e.dueDate }; }
        return ctx.kernel.invoke("vulns.applyResults", { feed: feed.name, checked: comps.map((c) => c.id), results: Object.fromEntries(results), kev: kevSubset }, ctx.actor);
      },
    }),
    defineOp({
      name: "vulns.applyResults",
      method: "POST",
      path: "/vulnerabilities/results",
      permission: "vulnerabilities.write",
      input: z.object({ feed: z.string().max(100), checked: z.array(z.string()).max(20000), results: z.record(z.string(), z.array(advisorySchema)), kev: z.record(z.string(), z.object({ dueDate: z.string().nullable() })) }),
      handler: (ctx, i) => applyResults(ctx, i),
    }),
    defineOp({
      name: "vulns.importSbom",
      method: "POST",
      path: "/vulnerabilities/sbom",
      permission: "vulnerabilities.write",
      input: z.object({ sbom: z.unknown(), assetId: z.string().nullable().optional() }),
      async handler(ctx, { sbom, assetId }) {
        const found = componentsFromSbom(sbom);
        const repo = ctx.store.table("vuln_component");
        const existing = await repo.list(assetId ? { asset_id: assetId } : {});
        const key = (c: Record<string, unknown>) => String(c.purl || `${String(c.name)}@${String(c.version ?? "")}`);
        const have = new Set(existing.map(key));
        let created = 0;
        for (const c of found) {
          if (have.has(key(c))) continue;
          have.add(key(c));
          await ctx.call("component.create", { name: c.name, version: c.version, purl: c.purl, ecosystem: c.ecosystem, asset_id: assetId ?? null, watched: true });
          created++;
        }
        return { found: found.length, created, skipped: found.length - created };
      },
    }),
    defineOp({
      name: "vulns.summary",
      method: "GET",
      path: "/vulnerabilities/summary",
      permission: "vulnerabilities.read",
      input: z.object({}),
      async handler(ctx) {
        const f = await ctx.store.table("vuln_finding").list();
        const c = await ctx.store.table("vuln_component").list();
        const open = f.filter((x) => OPEN_STATUSES.includes(String(x.status)));
        const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, open.filter((x) => x.severity === s).length]));
        const lastChecked = c.map((x) => x.last_checked_at as string | null).filter(Boolean).sort().pop() ?? null;
        return {
          feed: ctx.kernel.service<VulnFeed>("vulnFeed")?.name ?? null,
          components: c.length,
          watched: c.filter((x) => x.watched).length,
          open: open.length,
          kev: open.filter((x) => x.kev).length,
          overdue: open.filter((x) => x.due_at && Date.parse(String(x.due_at)) < Date.now()).length,
          bySeverity,
          lastChecked,
          top: open
            .sort((a, b) => Number(b.kev) - Number(a.kev) || SEVERITIES.indexOf(a.severity as never) - SEVERITIES.indexOf(b.severity as never))
            .slice(0, 8)
            .map((x) => ({ id: x.id, title: x.title, severity: x.severity, kev: !!x.kev, due_at: x.due_at, status: x.status })),
        };
      },
    }),
  ],
  async nextActions(ctx) {
    const open = (await ctx.store.table("vuln_finding").list()).filter((x) => OPEN_STATUSES.includes(String(x.status)));
    const out = [];
    for (const f of open) {
      const overdue = f.due_at && Date.parse(String(f.due_at)) < Date.now();
      if (f.kev || f.severity === "critical" || overdue)
        out.push({
          id: `vuln:${f.id}`,
          title: `${f.kev ? "Exploited vulnerability" : f.severity === "critical" ? "Critical vulnerability" : "Overdue vulnerability"}: ${String(f.cve_id ?? f.title)}`,
          detail: `${overdue ? "Overdue since" : "Fix by"} ${String(f.due_at ?? "").slice(0, 10)}`,
          priority: f.kev ? 96 : overdue ? 88 : 84,
          href: `/vulnerabilities/${f.id}`,
          module: "vulnerabilities",
        });
    }
    const comps = await ctx.store.table("vuln_component").list({ watched: true });
    const stale = comps.filter((c) => !c.last_checked_at || Date.parse(String(c.last_checked_at)) < Date.now() - 7 * 864e5);
    if (stale.length) out.push({ id: "vuln:stale-check", title: "Run a CVE check", detail: `${stale.length} watched components not checked in the last 7 days`, priority: 45, href: "/vulnerabilities/watch", module: "vulnerabilities" });
    return out;
  },
  async metrics(ctx) {
    const open = (await ctx.store.table("vuln_finding").list()).filter((x) => OPEN_STATUSES.includes(String(x.status)));
    const hot = open.filter((x) => x.kev || x.severity === "critical").length;
    return [{ key: "vulns.open", label: "Open vulnerabilities", value: open.length, tone: hot ? "bad" : open.length ? "warn" : "ok", href: "/vulnerabilities/watch" }];
  },
  async reviewInputs(ctx) {
    const f = await ctx.store.table("vuln_finding").list();
    const open = f.filter((x) => OPEN_STATUSES.includes(String(x.status)));
    return [
      {
        key: "vulns",
        title: "Technical vulnerabilities (A.8.8)",
        items: [
          { label: "Open", value: open.length },
          { label: "Known exploited (KEV)", value: open.filter((x) => x.kev).length },
          { label: "Past fix-by date", value: open.filter((x) => x.due_at && Date.parse(String(x.due_at)) < Date.now()).length },
          { label: "Fixed", value: f.filter((x) => x.status === "fixed").length },
          { label: "Risk accepted", value: f.filter((x) => x.status === "risk_accepted").length },
        ],
      },
    ];
  },
});
export default vulnerabilitiesModule;

import { z } from "zod";
import {
  AppError,
  SYSTEM_ACTOR,
  can,
  defineEntityModule,
  defineOp,
  nowIso,
  type EntityDef,
  type EventSink,
  type NextAction,
  type Notifier,
  type OpContext,
  type Row,
} from "@fathom/core";
import { feedCanCheck, type Advisory, type FeedComponent, type KevEntry, type VulnFeed } from "./feeds.js";
import type { SbomSource } from "./sources.js";

export * from "./feeds.js";
export * from "./cvss.js";
export * from "./sources.js";

export const ECOSYSTEMS = [
  "npm",
  "pypi",
  "maven",
  "nuget",
  "go",
  "cargo",
  "packagist",
  "rubygems",
  "debian",
  "alpine",
  "ubuntu",
  "other",
] as const;
export const OPEN_STATUSES = ["new", "triage", "mitigating"];
const SEVERITIES = ["critical", "high", "medium", "low", "unknown"] as const;

export const vulnSettings = z.object({
  slaCriticalDays: z.number().int().min(1).max(365).default(7).describe("Fix within (days): critical"),
  slaHighDays: z.number().int().min(1).max(365).default(30).describe("Fix within (days): high"),
  slaMediumDays: z.number().int().min(1).max(365).default(90).describe("Fix within (days): medium"),
  slaLowDays: z.number().int().min(1).max(730).default(180).describe("Fix within (days): low / unknown"),
  kevOverrides: z.boolean().default(true).describe("Use the CISA KEV due date when it is earlier"),
  notifyMinSeverity: z
    .enum(["critical", "high", "medium", "low", "off"])
    .default("high")
    .describe("Notify about new vulnerabilities from this severity (known exploited ones always)"),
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
    {
      name: "name",
      type: "text",
      label: "Component",
      required: true,
      list: true,
      help: "Package name, e.g. lodash or org.apache.logging.log4j:log4j-core",
    },
    {
      name: "ecosystem",
      type: "enum",
      label: "Ecosystem",
      options: [...ECOSYSTEMS],
      list: true,
      default: "npm",
    },
    { name: "version", type: "text", label: "Version", list: true },
    {
      name: "purl",
      type: "text",
      label: "Package URL (purl)",
      help: "Optional. e.g. pkg:npm/lodash@4.17.20 — takes precedence over name/ecosystem/version.",
      minExperience: "standard",
    },
    { name: "asset_id", type: "ref", ref: "asset", label: "Asset", list: true },
    { name: "owner_id", type: "user", label: "Owner" },
    { name: "watched", type: "bool", label: "Watch for vulnerabilities", default: true },
    { name: "notes", type: "longtext", label: "Notes" },
    {
      name: "cpe",
      type: "text",
      label: "CPE",
      help: "For server products without a package, e.g. cpe:2.3:a:postgresql:postgresql:16.4:*:*:*:*:*:*:* (checked against the NVD).",
      minExperience: "standard",
      addedIn: "0002_sources",
    },
    {
      name: "origin",
      type: "enum",
      label: "Found by",
      options: ["manual", "sbom", "archlens"],
      default: "manual",
      list: true,
      minExperience: "standard",
      addedIn: "0002_sources",
    },
    {
      name: "external_ref",
      type: "text",
      label: "Source reference",
      help: "Set by an integration; leave as is.",
      minExperience: "expert",
      addedIn: "0002_sources",
    },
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
    {
      name: "severity",
      type: "enum",
      label: "Severity",
      options: [...SEVERITIES],
      list: true,
      default: "unknown",
    },
    { name: "cvss", type: "number", label: "CVSS score", min: 0, max: 10, minExperience: "standard" },
    { name: "kev", type: "bool", label: "Known exploited (CISA KEV)", list: true, default: false },
    {
      name: "status",
      type: "enum",
      label: "Status",
      options: ["new", "triage", "mitigating", "not_affected", "risk_accepted", "fixed"],
      list: true,
      default: "new",
    },
    { name: "owner_id", type: "user", label: "Owner" },
    { name: "fixed_version", type: "text", label: "Fixed in version" },
    {
      name: "justification",
      type: "longtext",
      label: "Justification / analysis",
      help: "Required when marking as not affected or accepting the risk.",
    },
    { name: "first_seen_at", type: "date", label: "First seen", minExperience: "standard" },
    { name: "kev_due_at", type: "date", label: "KEV due date", minExperience: "expert" },
    { name: "advisory_id", type: "text", label: "Advisory id", minExperience: "expert" },
    { name: "url", type: "text", label: "Reference URL", minExperience: "standard" },
    {
      name: "cra_reportable",
      type: "bool",
      label: "Report under the CRA (actively exploited, in a product we supply)",
      help: "EU Cyber Resilience Act Art. 14: early warning within 24 h, notification within 72 h, final report within 14 days of a fix, via the ENISA single reporting platform.",
      minExperience: "expert",
      addedIn: "0003_cra",
    },
    {
      name: "cra_aware_at",
      type: "date",
      label: "Aware of active exploitation",
      minExperience: "expert",
      addedIn: "0003_cra",
    },
    {
      name: "cra_early_warning_at",
      type: "date",
      label: "CRA early warning sent (24 h)",
      minExperience: "expert",
      addedIn: "0003_cra",
    },
    {
      name: "cra_notified_at",
      type: "date",
      label: "CRA notification sent (72 h)",
      minExperience: "expert",
      addedIn: "0003_cra",
    },
    {
      name: "cra_final_report_at",
      type: "date",
      label: "CRA final report sent (14 days after fix)",
      minExperience: "expert",
      addedIn: "0003_cra",
    },
  ],
  computedColumns: [{ name: "due_at", type: "timestamp", label: "Fix by", list: true }],
  async compute(row, ctx) {
    if (!OPEN_STATUSES.includes(String(row.status ?? "new"))) return { due_at: null };
    const s = await settings(ctx);
    const days =
      { critical: s.slaCriticalDays, high: s.slaHighDays, medium: s.slaMediumDays }[String(row.severity)] ??
      s.slaLowDays;
    const base = Date.parse(String(row.first_seen_at ?? row.created_at ?? nowIso()));
    let due = (Number.isNaN(base) ? Date.now() : base) + days * 864e5;
    if (s.kevOverrides && row.kev && row.kev_due_at) due = Math.min(due, Date.parse(String(row.kev_due_at)));
    return { due_at: new Date(due).toISOString() };
  },
  validate(row) {
    if (
      (row.status === "not_affected" || row.status === "risk_accepted") &&
      !String(row.justification ?? "").trim()
    )
      throw new AppError("justification_required", "A justification is required for this status", 400);
    if (row.url && !/^https?:\/\//i.test(String(row.url)))
      throw new AppError("validation", "Reference URL must be http(s)", 400);
    if (row.cra_reportable && !row.cra_aware_at)
      throw new AppError(
        "validation",
        "Set when you became aware of the exploitation: the CRA deadlines run from it",
        400,
      );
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
  return {
    id: r.id,
    ecosystem: (r.ecosystem as string) ?? null,
    name: String(r.name),
    version: (r.version as string) || null,
    purl: (r.purl as string) || null,
    cpe: (r.cpe as string) || null,
  };
}

const SEVERITY_RANK: Record<string, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
  unknown: 0,
  off: 99,
};
interface Notable {
  id: string;
  title: string;
  severity: string;
  kev: boolean;
  ownerId: string | null;
  reason: "new" | "kev" | "reopened";
  cveId: string | null;
  component: string | null;
  version: string | null;
}

/** Apply feed results in one transaction: create new findings, update known ones, close those no longer reported. */
async function applyResults(
  ctx: OpContext,
  i: {
    feed: string;
    checked: string[];
    results: Record<string, Advisory[]>;
    kev: Record<string, { dueDate: string | null }>;
  },
) {
  const comps = ctx.store.table("vuln_component");
  const findings = ctx.store.table("vuln_finding");
  const now = nowIso();
  let created = 0,
    updated = 0,
    resolved = 0;
  const notable: Notable[] = [];
  for (const cid of i.checked) {
    const comp = await comps.get(cid);
    if (!comp) continue;
    const existing = await findings.list({ component_id: cid });
    const seen = new Set<string>();
    for (const a of i.results[cid] ?? []) {
      seen.add(a.cveId);
      const kev = i.kev[a.cveId];
      const prev = existing.find((f) => f.cve_id === a.cveId);
      const data = {
        severity: a.severity,
        cvss: a.cvss,
        kev: !!kev,
        kev_due_at: kev?.dueDate ? new Date(kev.dueDate).toISOString() : null,
        fixed_version: a.fixedVersion,
        advisory_id: a.advisoryId,
        url: a.url,
      };
      if (!prev) {
        const made = await ctx.call<Row>("vulnerability.create", {
          ...data,
          title:
            `${a.cveId} in ${String(comp.name)}${comp.version ? ` ${String(comp.version)}` : ""}${a.summary ? ` — ${a.summary}` : ""}`.slice(
              0,
              250,
            ),
          cve_id: a.cveId,
          component_id: cid,
          status: "new",
          owner_id: comp.owner_id ?? null,
          first_seen_at: now,
        });
        notable.push({
          id: made.id,
          title: String(made.title),
          severity: a.severity,
          kev: !!kev,
          ownerId: (comp.owner_id as string) ?? null,
          reason: "new",
          cveId: a.cveId,
          component: String(comp.name),
          version: (comp.version as string) || null,
        });
        created++;
      } else {
        const patch: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(data))
          if ((prev[k] ?? null) !== v && !(k === "kev" && Boolean(prev[k]) === v)) patch[k] = v;
        if (prev.status === "fixed")
          Object.assign(patch, {
            status: "new",
            justification: `Reported again by ${i.feed} on ${now.slice(0, 10)}.`,
          });
        if (prev.status === "fixed" || (kev && !prev.kev && OPEN_STATUSES.includes(String(prev.status))))
          notable.push({
            id: prev.id,
            title: String(prev.title),
            severity: a.severity,
            kev: !!kev,
            ownerId: (prev.owner_id as string) ?? null,
            reason: prev.status === "fixed" ? "reopened" : "kev",
            cveId: a.cveId,
            component: String(comp.name),
            version: (comp.version as string) || null,
          });
        if (Object.keys(patch).length) {
          await ctx.call("vulnerability.update", { id: prev.id, ...patch });
          updated++;
        }
      }
    }
    for (const f of existing)
      if (
        OPEN_STATUSES.includes(String(f.status)) &&
        f.cve_id &&
        !seen.has(String(f.cve_id)) &&
        f.advisory_id
      ) {
        await ctx.call("vulnerability.update", {
          id: f.id,
          status: "fixed",
          justification: `No longer reported by ${i.feed} for ${String(comp.name)} ${String(comp.version ?? "")} (${now.slice(0, 10)}).`,
        });
        resolved++;
      }
    const open = (await findings.list({ component_id: cid })).filter((f) =>
      OPEN_STATUSES.includes(String(f.status)),
    ).length;
    await comps.update(cid, { last_checked_at: now, open_findings: open });
  }
  // KEV enrichment for manually entered findings
  for (const f of await findings.list({ kev: false }))
    if (f.cve_id && i.kev[String(f.cve_id)]) {
      await ctx.call("vulnerability.update", {
        id: f.id,
        kev: true,
        kev_due_at: i.kev[String(f.cve_id)]!.dueDate
          ? new Date(i.kev[String(f.cve_id)]!.dueDate!).toISOString()
          : null,
      });
      if (OPEN_STATUSES.includes(String(f.status)))
        notable.push({
          id: f.id,
          title: String(f.title),
          severity: String(f.severity),
          kev: true,
          ownerId: (f.owner_id as string) ?? null,
          reason: "kev",
          cveId: String(f.cve_id),
          component: null,
          version: null,
        });
      updated++;
    }
  await ctx.audit("vulnerabilities.check", "component", null, {
    feed: i.feed,
    checked: i.checked.length,
    created,
    updated,
    resolved,
  });
  return { checked: i.checked.length, created, updated, resolved, notable };
}

/**
 * Report each new, newly exploited or reopened vulnerability to the "events" service, when the runtime provides one
 * (outside any transaction). A failure is logged in the audit trail and never stops the check.
 */
async function reportFindings(ctx: OpContext, notable: Notable[]): Promise<void> {
  const events = ctx.kernel.service<EventSink>("events");
  if (!events) return;
  for (const n of notable) {
    try {
      await events.emit(
        "cve.matched",
        {
          findingId: n.id,
          cve: n.cveId,
          component: n.component,
          version: n.version,
          severity: n.severity,
          knownExploited: n.kev,
          reason: n.reason,
          title: n.title,
          link: `/vulnerabilities/${n.id}`,
        },
        { subject: n.cveId ?? n.id, id: `${n.id}:${n.reason}` },
      );
    } catch (e) {
      await ctx.audit("vulnerabilities.event_failed", "vulnerability", n.id, {
        error: (e as Error).message.slice(0, 200),
      });
      return;
    }
  }
}

/** Tell people about new, newly exploited and reopened vulnerabilities (outside any transaction). */
async function notifyFindings(ctx: OpContext, notable: Notable[]): Promise<number> {
  const notifier = ctx.kernel.service<Notifier>("notifier");
  if (!notifier || !notable.length || !(await notifier.channels()).length) return 0;
  const s = await settings(ctx);
  const min = SEVERITY_RANK[s.notifyMinSeverity] ?? 3;
  const pick = notable.filter((n) => n.kev || (SEVERITY_RANK[n.severity] ?? 0) >= min);
  if (!pick.length) return 0;
  pick.sort(
    (a, b) =>
      Number(b.kev) - Number(a.kev) || (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0),
  );
  const users = ctx.store.table("app_user");
  const to = new Set<string>();
  for (const id of new Set(pick.map((n) => n.ownerId).filter((x): x is string => !!x))) {
    const u = await users.get(id);
    if (u?.email && u.active !== false) to.add(String(u.email));
  }
  const kev = pick.filter((n) => n.kev).length;
  const label = (n: Notable) =>
    `${n.kev ? "[KNOWN EXPLOITED] " : ""}[${n.severity}] ${n.title}${n.reason === "reopened" ? " (reported again)" : n.reason === "kev" ? " (now known to be exploited)" : ""}`;
  await notifier.notify({
    title: kev
      ? `${kev} known exploited ${kev === 1 ? "vulnerability needs" : "vulnerabilities need"} action`
      : `${pick.length} new ${pick.length === 1 ? "vulnerability" : "vulnerabilities"} to triage`,
    lines: pick.map(label),
    href: pick.length === 1 ? `/vulnerabilities/${pick[0]!.id}` : "/vulnerabilities/watch",
    severity: kev || pick.some((n) => n.severity === "critical") ? "critical" : "warning",
    to: [...to],
  });
  return pick.length;
}

export interface SbomComponent {
  name: string;
  version: string | null;
  purl: string | null;
  cpe: string | null;
  ecosystem: string;
  /** archlens: the app, store or system the component belongs to. */
  object: { id: string; name: string; type: string } | null;
  evidence: string | null;
}

/** Extract components from a CycloneDX (JSON) or SPDX (JSON) SBOM. */
export function componentsFromSbom(sbom: unknown): SbomComponent[] {
  const out: SbomComponent[] = [];
  const eco = (purl: string | null) => {
    const t = purl ? /^pkg:([^/]+)\//.exec(purl)?.[1] : null;
    const map: Record<string, string> = {
      npm: "npm",
      pypi: "pypi",
      maven: "maven",
      nuget: "nuget",
      golang: "go",
      cargo: "cargo",
      composer: "packagist",
      gem: "rubygems",
      deb: "debian",
      apk: "alpine",
    };
    return (t && map[t]) || "other";
  };
  const s = sbom as {
    bomFormat?: string;
    components?: unknown[];
    spdxVersion?: string;
    packages?: unknown[];
  };
  if (s?.bomFormat === "CycloneDX") {
    type Cdx = {
      type?: string;
      name?: string;
      group?: string;
      version?: string;
      purl?: string;
      cpe?: string;
      components?: unknown[];
      properties?: { name?: string; value?: string }[];
    };
    const walk = (list: unknown[] | undefined) => {
      for (const c of (list ?? []) as Cdx[]) {
        const prop = (n: string) => c.properties?.find((p) => p.name === n)?.value ?? null;
        const objectId = prop("archlens:object-id");
        const purl = c.purl ?? null;
        // npm scopes and Go module paths read naturally with "/", Maven groups with ":".
        const sep = /^pkg:(npm|golang|docker)\//.test(purl ?? "") ? "/" : ":";
        const name = c.group && c.group !== "library" ? `${c.group}${sep}${c.name}` : c.name;
        if (name)
          out.push({
            name,
            version: c.version ?? null,
            purl,
            cpe: c.cpe ?? null,
            ecosystem: eco(purl),
            object: objectId
              ? {
                  id: objectId,
                  name: prop("archlens:object-name") ?? "",
                  type: prop("archlens:object-type") ?? "app",
                }
              : null,
            evidence: prop("archlens:evidence"),
          });
        walk(c.components);
      }
    };
    walk(s.components);
  } else if (s?.spdxVersion) {
    for (const p of (s.packages ?? []) as {
      name?: string;
      versionInfo?: string;
      externalRefs?: { referenceType?: string; referenceLocator?: string }[];
    }[]) {
      if (!p.name) continue;
      const purl = p.externalRefs?.find((r) => r.referenceType === "purl")?.referenceLocator ?? null;
      const cpe = p.externalRefs?.find((r) => r.referenceType === "cpe23Type")?.referenceLocator ?? null;
      out.push({
        name: p.name,
        version: p.versionInfo ?? null,
        purl,
        cpe,
        ecosystem: eco(purl),
        object: null,
        evidence: null,
      });
    }
  } else
    throw new AppError("unsupported_sbom", "Unsupported SBOM: expected CycloneDX JSON or SPDX JSON", 400);
  return out;
}

/** A component's identity across versions: purl or CPE without the version, else its name. */
export function componentKey(c: { name: string; purl?: string | null; cpe?: string | null }): string {
  if (c.purl) return c.purl.replace(/@[^?#]*/, "");
  if (c.cpe) return c.cpe.split(":").slice(0, 5).join(":");
  return c.name.toLowerCase();
}

const ASSET_TYPE: Record<string, string> = { system: "service", app: "software", store: "information" };

/**
 * Apply SBOMs from an automatic source in one transaction. Components are matched by source,
 * object and identity, so a new version updates the component instead of adding one; components
 * no longer reported stop being watched (they are kept for the record). With the assets module,
 * every app, store or system gets an asset (without an owner: someone has to take it).
 */
async function applySbom(
  ctx: OpContext,
  i: { source: string; sourceName: string; landscapes: { id: string; name: string; sbom: unknown }[] },
) {
  const comps = ctx.store.table("vuln_component");
  const withAssets = ctx.kernel.isEnabled("assets") && can(ctx.actor, "assets.write");
  const assets = withAssets ? ctx.store.table("asset") : null;
  const now = nowIso();
  let created = 0,
    updated = 0,
    unwatched = 0,
    assetsCreated = 0;
  const existing = (await comps.list()).filter((c) => c.origin === i.source);
  for (const l of i.landscapes) {
    const found = componentsFromSbom(l.sbom);
    const seen = new Set<string>();
    const assetFor = new Map<string, string | null>();
    for (const c of found) {
      const objectId = c.object?.id ?? "landscape";
      const ref = `${i.source}:${l.id}:${objectId}:${componentKey(c)}`;
      if (seen.has(ref)) continue;
      seen.add(ref);
      let assetId: string | null = null;
      if (assets && c.object) {
        if (!assetFor.has(c.object.id)) {
          const aref = `${i.source}:${c.object.id}`;
          let a = (await assets.list({ external_ref: aref }))[0];
          if (!a) {
            a = await ctx.call<Row>("asset.create", {
              name: c.object.name || "Unnamed",
              asset_type: ASSET_TYPE[c.object.type] ?? "software",
              classification: "internal",
              location: `${i.sourceName}: ${l.name}`,
              description: `Added automatically from ${i.sourceName} (landscape ${l.name}). Give it an owner and a classification.`,
              external_ref: aref,
            });
            assetsCreated++;
          }
          assetFor.set(c.object.id, a.id);
        }
        assetId = assetFor.get(c.object.id) ?? null;
      }
      const data = {
        name: c.name,
        version: c.version,
        purl: c.purl,
        cpe: c.cpe,
        ecosystem: c.ecosystem,
        asset_id: assetId,
      };
      const prev = existing.find((x) => x.external_ref === ref);
      if (!prev) {
        await ctx.call("component.create", {
          ...data,
          origin: i.source,
          external_ref: ref,
          watched: true,
          notes: c.evidence ? `Found in ${c.evidence}` : null,
        });
        created++;
      } else {
        const patch: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(data))
          if ((prev[k] ?? null) !== (v ?? null) && !(k === "asset_id" && !v)) patch[k] = v;
        if (!prev.watched && String(prev.notes ?? "").startsWith("No longer reported"))
          Object.assign(patch, { watched: true, notes: c.evidence ? `Found in ${c.evidence}` : null });
        if (Object.keys(patch).length) {
          await ctx.call("component.update", { id: prev.id, ...patch });
          updated++;
        }
      }
    }
    for (const c of existing)
      if (
        String(c.external_ref ?? "").startsWith(`${i.source}:${l.id}:`) &&
        !seen.has(String(c.external_ref)) &&
        c.watched
      ) {
        await ctx.call("component.update", {
          id: c.id,
          watched: false,
          notes: `No longer reported by ${i.sourceName} (${now.slice(0, 10)}).`,
        });
        unwatched++;
      }
  }
  await ctx.audit("vulnerabilities.sync", "component", null, {
    source: i.sourceName,
    landscapes: i.landscapes.map((l) => l.name),
    created,
    updated,
    unwatched,
    assetsCreated,
  });
  return { landscapes: i.landscapes.length, created, updated, unwatched, assetsCreated };
}

/** Network part of a sync: fetch from the source, then apply in a transaction. */
async function syncFromSource(ctx: OpContext) {
  const source = ctx.kernel.service<SbomSource>("sbomSource");
  if (!source)
    throw new AppError(
      "source_unavailable",
      "No architecture source (archlens) is configured for this installation",
      503,
    );
  const { sboms, errors } = await source.fetch();
  // What the source could not read (archlens: a private repository without a token, …) is in each SBOM's metadata.
  for (const b of sboms) {
    const meta = (b.sbom as { metadata?: { properties?: { name?: unknown; value?: unknown }[] } } | null)
      ?.metadata;
    for (const p of meta?.properties ?? [])
      if (typeof p.name === "string" && /:(note|error)$/.test(p.name) && typeof p.value === "string")
        errors.push(`${b.name}: ${p.value}`.slice(0, 500));
  }
  const r = await ctx.kernel.invoke<Awaited<ReturnType<typeof applySbom>>>(
    "vulns.applySbom",
    { source: source.id, sourceName: source.name, landscapes: sboms },
    ctx.actor,
  );
  return { ...r, errors };
}

/** Check watched components against the feed; notify about what is new. */
async function check(ctx: OpContext, componentId?: string) {
  const feed = ctx.kernel.service<VulnFeed>("vulnFeed");
  if (!feed)
    throw new AppError("feed_unavailable", "No vulnerability feed is configured for this installation", 503);
  const rows = componentId
    ? [await ctx.store.table("vuln_component").get(componentId)].filter((r): r is Row => !!r)
    : await ctx.store.table("vuln_component").list({ watched: true });
  const comps = rows.map(feedComponent);
  const results = await feed.query(comps);
  let kev = new Map<string, KevEntry>();
  if (feed.knownExploited) kev = await feed.knownExploited().catch(() => new Map());
  const ids = new Set([...results.values()].flat().map((a) => a.cveId));
  for (const f of await ctx.store.table("vuln_finding").list()) if (f.cve_id) ids.add(String(f.cve_id));
  const kevSubset: Record<string, { dueDate: string | null }> = {};
  for (const id of ids) {
    const e = kev.get(id);
    if (e) kevSubset[id] = { dueDate: e.dueDate };
  }
  // Only components the feed answered for count as checked; the others keep their findings.
  const checked = comps.filter((c) => results.has(c.id)).map((c) => c.id);
  const r = await ctx.kernel.invoke<Awaited<ReturnType<typeof applyResults>>>(
    "vulns.applyResults",
    { feed: feed.name, checked, results: Object.fromEntries(results), kev: kevSubset },
    ctx.actor,
  );
  const { notable, ...counts } = r;
  await reportFindings(ctx, notable);
  let notified = 0;
  try {
    notified = await notifyFindings(ctx, notable);
  } catch (e) {
    return { ...counts, notified, notifyError: (e as Error).message };
  }
  return { ...counts, notified };
}

/**
 * The whole automatic round, for the scheduler and the "Check now" button: refresh components
 * from the architecture source (when there is one), then check them.
 */
export async function runVulnerabilityWatch(kernel: OpContext["kernel"]) {
  const sync = kernel.service<SbomSource>("sbomSource")
    ? await kernel.invoke<Awaited<ReturnType<typeof syncFromSource>>>("vulns.sync", {}, SYSTEM_ACTOR)
    : null;
  const checked = await kernel.invoke<Awaited<ReturnType<typeof check>>>("vulns.check", {}, SYSTEM_ACTOR);
  return { sync, check: checked };
}

const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");

/** CRA Art. 14 deadlines for an actively exploited vulnerability in a product we supply. */
export function craActions(f: Row): NextAction[] {
  const aware = Date.parse(String(f.cra_aware_at ?? ""));
  if (Number.isNaN(aware)) return [];
  const base = { href: `/vulnerabilities/${f.id}`, module: "vulnerabilities" };
  const name = String(f.cve_id ?? f.title);
  if (!f.cra_early_warning_at)
    return [
      {
        ...base,
        id: `vuln:${f.id}:cra-ew`,
        title: `CRA early warning due for ${name}`,
        detail: `Deadline ${fmt(aware + 24 * 36e5)} (ENISA single reporting platform)`,
        priority: 99,
      },
    ];
  if (!f.cra_notified_at)
    return [
      {
        ...base,
        id: `vuln:${f.id}:cra-n`,
        title: `CRA vulnerability notification due for ${name}`,
        detail: `Deadline ${fmt(aware + 72 * 36e5)}`,
        priority: 97,
      },
    ];
  if (!f.cra_final_report_at && f.status === "fixed")
    return [
      {
        ...base,
        id: `vuln:${f.id}:cra-final`,
        title: `CRA final report due for ${name}`,
        detail: "Within 14 days after the fix was made available",
        priority: 80,
      },
    ];
  return [];
}

export const vulnerabilitiesModule = defineEntityModule({
  id: "vulnerabilities",
  version: "0.1.0",
  displayName: "CVE watch",
  description:
    "Watches software components (manual or SBOM import) for published vulnerabilities (OSV.dev, CISA KEV) with fix-by dates (A.8.8).",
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
      handler: (ctx, { componentId }) => check(ctx, componentId),
    }),
    defineOp({
      name: "vulns.applyResults",
      method: "POST",
      path: "/vulnerabilities/results",
      permission: "vulnerabilities.write",
      input: z.object({
        feed: z.string().max(100),
        checked: z.array(z.string()).max(20000),
        results: z.record(z.string(), z.array(advisorySchema)),
        kev: z.record(z.string(), z.object({ dueDate: z.string().nullable() })),
      }),
      handler: (ctx, i) => applyResults(ctx, i),
    }),
    defineOp({
      name: "vulns.sync",
      method: "POST",
      path: "/vulnerabilities/sync",
      permission: "vulnerabilities.write",
      mutates: false, // network I/O outside the transaction; applied in vulns.applySbom
      input: z.object({}),
      handler: (ctx) => syncFromSource(ctx),
    }),
    defineOp({
      name: "vulns.applySbom",
      method: "POST",
      path: "/vulnerabilities/sync/results",
      permission: "vulnerabilities.write",
      input: z.object({
        source: z.string().min(1).max(40),
        sourceName: z.string().max(200),
        landscapes: z
          .array(z.object({ id: z.string().min(1).max(200), name: z.string().max(200), sbom: z.unknown() }))
          .max(500),
      }),
      handler: (ctx, i) => applySbom(ctx, i),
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
        const key = (c: { purl?: unknown; name?: unknown; version?: unknown }) =>
          String(c.purl || `${String(c.name)}@${String(c.version ?? "")}`);
        const have = new Set(existing.map((r) => key(r as { purl?: unknown })));
        let created = 0;
        for (const c of found) {
          if (have.has(key(c))) continue;
          have.add(key(c));
          await ctx.call("component.create", {
            name: c.name,
            version: c.version,
            purl: c.purl,
            cpe: c.cpe,
            ecosystem: c.ecosystem,
            asset_id: assetId ?? null,
            watched: true,
            origin: "sbom",
          });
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
        const bySeverity = Object.fromEntries(
          SEVERITIES.map((s) => [s, open.filter((x) => x.severity === s).length]),
        );
        const lastChecked =
          c
            .map((x) => x.last_checked_at as string | null)
            .filter(Boolean)
            .sort()
            .pop() ?? null;
        const source = ctx.kernel.service<SbomSource>("sbomSource");
        const notifier = ctx.kernel.service<Notifier>("notifier");
        return {
          feed: ctx.kernel.service<VulnFeed>("vulnFeed")?.name ?? null,
          source: source
            ? {
                name: source.name,
                url: source.url,
                components: c.filter((x) => x.origin === source.id && x.watched).length,
              }
            : null,
          notify: (await notifier?.channels()) ?? [],
          uncheckable: c.filter((x) => x.watched && !feedCanCheck(feedComponent(x))).length,
          components: c.length,
          watched: c.filter((x) => x.watched).length,
          open: open.length,
          kev: open.filter((x) => x.kev).length,
          overdue: open.filter((x) => x.due_at && Date.parse(String(x.due_at)) < Date.now()).length,
          bySeverity,
          lastChecked,
          top: open
            .sort(
              (a, b) =>
                Number(b.kev) - Number(a.kev) ||
                SEVERITIES.indexOf(a.severity as never) - SEVERITIES.indexOf(b.severity as never),
            )
            .slice(0, 8)
            .map((x) => ({
              id: x.id,
              title: x.title,
              severity: x.severity,
              kev: !!x.kev,
              due_at: x.due_at,
              status: x.status,
            })),
        };
      },
    }),
  ],
  async nextActions(ctx) {
    const open = (await ctx.store.table("vuln_finding").list()).filter((x) =>
      OPEN_STATUSES.includes(String(x.status)),
    );
    const out: NextAction[] = [];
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
    for (const f of await ctx.store.table("vuln_finding").list({ cra_reportable: true }))
      out.push(...craActions(f));
    const comps = (await ctx.store.table("vuln_component").list({ watched: true })).filter((c) =>
      feedCanCheck(feedComponent(c)),
    );
    const stale = comps.filter(
      (c) => !c.last_checked_at || Date.parse(String(c.last_checked_at)) < Date.now() - 7 * 864e5,
    );
    if (stale.length)
      out.push({
        id: "vuln:stale-check",
        title: "Run a CVE check",
        detail: `${stale.length} watched components not checked in the last 7 days`,
        priority: 45,
        href: "/vulnerabilities/watch",
        module: "vulnerabilities",
      });
    return out;
  },
  async metrics(ctx) {
    const open = (await ctx.store.table("vuln_finding").list()).filter((x) =>
      OPEN_STATUSES.includes(String(x.status)),
    );
    const hot = open.filter((x) => x.kev || x.severity === "critical").length;
    return [
      {
        key: "vulns.open",
        label: "Open vulnerabilities",
        value: open.length,
        tone: hot ? "bad" : open.length ? "warn" : "ok",
        href: "/vulnerabilities/watch",
      },
    ];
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
          {
            label: "Past fix-by date",
            value: open.filter((x) => x.due_at && Date.parse(String(x.due_at)) < Date.now()).length,
          },
          { label: "Fixed", value: f.filter((x) => x.status === "fixed").length },
          { label: "Risk accepted", value: f.filter((x) => x.status === "risk_accepted").length },
        ],
      },
    ];
  },
});
export default vulnerabilitiesModule;

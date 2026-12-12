import { severityFromScore, cvss3BaseScore, type Severity } from "./cvss.js";

/** A watched software component as sent to a feed. */
export interface FeedComponent {
  id: string;
  ecosystem: string | null;
  name: string;
  version: string | null;
  purl: string | null;
}

export interface Advisory {
  /** Feed identifier (e.g. GHSA-… or OSV id). */
  advisoryId: string;
  /** CVE identifier when one exists, else the advisory id. */
  cveId: string;
  summary: string;
  severity: Severity;
  cvss: number | null;
  publishedAt: string | null;
  fixedVersion: string | null;
  url: string | null;
}

export interface KevEntry { cveId: string; dateAdded: string; dueDate: string | null }

/** Source of vulnerability data. Injected by the runtime as kernel service "vulnFeed". */
export interface VulnFeed {
  readonly name: string;
  query(components: FeedComponent[]): Promise<Map<string, Advisory[]>>;
  /** CISA Known Exploited Vulnerabilities catalogue, keyed by CVE id. */
  knownExploited?(): Promise<Map<string, KevEntry>>;
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/** Map our ecosystem codes to OSV ecosystem names. */
export const OSV_ECOSYSTEMS: Record<string, string> = {
  npm: "npm", pypi: "PyPI", maven: "Maven", nuget: "NuGet", go: "Go", cargo: "crates.io",
  packagist: "Packagist", rubygems: "RubyGems", debian: "Debian", alpine: "Alpine", ubuntu: "Ubuntu",
};

interface OsvVuln {
  id: string;
  summary?: string;
  details?: string;
  aliases?: string[];
  published?: string;
  severity?: { type: string; score: string }[];
  database_specific?: { severity?: string };
  affected?: { package?: { name?: string; ecosystem?: string; purl?: string }; ranges?: { events?: Record<string, string>[] }[]; database_specific?: { severity?: string } }[];
  references?: { type?: string; url: string }[];
}

const LABEL_SEVERITY: Record<string, Severity> = { CRITICAL: "critical", HIGH: "high", MODERATE: "medium", MEDIUM: "medium", LOW: "low" };

/** Convert an OSV record into an Advisory for the given component. Exported for tests. */
export function advisoryFromOsv(v: OsvVuln, c: FeedComponent): Advisory {
  const vector = v.severity?.find((s) => s.type === "CVSS_V3")?.score;
  const score = vector ? cvss3BaseScore(vector) : null;
  const label = v.database_specific?.severity ?? v.affected?.find((a) => a.database_specific?.severity)?.database_specific?.severity;
  const severity = score !== null ? severityFromScore(score) : (LABEL_SEVERITY[(label ?? "").toUpperCase()] ?? "unknown");
  const affected = v.affected?.find((a) => a.package?.name === c.name || (c.purl && a.package?.purl && c.purl.startsWith(a.package.purl))) ?? v.affected?.[0];
  const fixed = affected?.ranges?.flatMap((r) => r.events ?? []).find((e) => e.fixed)?.fixed ?? null;
  const cve = [v.id, ...(v.aliases ?? [])].find((x) => /^CVE-\d{4}-\d+$/.test(x));
  const url = v.references?.find((r) => r.type === "ADVISORY")?.url ?? v.references?.[0]?.url ?? `https://osv.dev/vulnerability/${encodeURIComponent(v.id)}`;
  return {
    advisoryId: v.id,
    cveId: cve ?? v.id,
    summary: (v.summary ?? v.details ?? "").split("\n")[0]!.slice(0, 300),
    severity,
    cvss: score,
    publishedAt: v.published ?? null,
    fixedVersion: fixed,
    url,
  };
}

/**
 * OSV.dev (open, no API key) plus the CISA KEV catalogue. Only these fixed HTTPS hosts are contacted,
 * so the feed cannot be used for SSRF. Batches of up to 1000 queries per request.
 */
export class OsvFeed implements VulnFeed {
  readonly name = "OSV.dev + CISA KEV";
  static readonly HOSTS = ["api.osv.dev", "www.cisa.gov"];
  private readonly f: FetchFn;
  private kevCache: { at: number; data: Map<string, KevEntry> } | null = null;
  constructor(opts: { fetch?: FetchFn; osvUrl?: string; kevUrl?: string; timeoutMs?: number } = {}) {
    const base = opts.fetch ?? ((u, i) => fetch(u, i));
    const timeout = opts.timeoutMs ?? 30_000;
    this.f = (u, i) => {
      const host = new URL(u).hostname;
      if (new URL(u).protocol !== "https:" || !OsvFeed.HOSTS.includes(host)) throw new Error(`Feed host not allowed: ${host}`);
      return base(u, { ...i, signal: AbortSignal.timeout(timeout), redirect: "error" });
    };
    this.osvUrl = opts.osvUrl ?? "https://api.osv.dev";
    this.kevUrl = opts.kevUrl ?? "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";
  }
  private readonly osvUrl: string;
  private readonly kevUrl: string;

  async query(components: FeedComponent[]): Promise<Map<string, Advisory[]>> {
    const out = new Map<string, Advisory[]>();
    const queryable = components.filter((c) => c.purl || (c.ecosystem && OSV_ECOSYSTEMS[c.ecosystem] && c.version));
    const details = new Map<string, OsvVuln>();
    for (let i = 0; i < queryable.length; i += 1000) {
      const chunk = queryable.slice(i, i + 1000);
      const queries = chunk.map((c) =>
        c.purl ? { package: { purl: c.purl } } : { package: { name: c.name, ecosystem: OSV_ECOSYSTEMS[c.ecosystem!] }, version: c.version },
      );
      const res = await this.f(`${this.osvUrl}/v1/querybatch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ queries }) });
      if (!res.ok) throw new Error(`OSV query failed (${res.status})`);
      const body = (await res.json()) as { results: { vulns?: { id: string }[] }[] };
      for (const [j, r] of body.results.entries()) {
        const c = chunk[j]!;
        const list: Advisory[] = [];
        for (const { id } of r.vulns ?? []) {
          let v = details.get(id);
          if (!v) {
            const d = await this.f(`${this.osvUrl}/v1/vulns/${encodeURIComponent(id)}`);
            if (!d.ok) continue;
            v = (await d.json()) as OsvVuln;
            details.set(id, v);
          }
          list.push(advisoryFromOsv(v, c));
        }
        out.set(c.id, list);
      }
    }
    return out;
  }

  async knownExploited(): Promise<Map<string, KevEntry>> {
    if (this.kevCache && Date.now() - this.kevCache.at < 6 * 3600_000) return this.kevCache.data;
    const res = await this.f(this.kevUrl);
    if (!res.ok) throw new Error(`KEV download failed (${res.status})`);
    const body = (await res.json()) as { vulnerabilities: { cveID: string; dateAdded: string; dueDate?: string }[] };
    const data = new Map(body.vulnerabilities.map((v) => [v.cveID, { cveId: v.cveID, dateAdded: v.dateAdded, dueDate: v.dueDate ?? null }]));
    this.kevCache = { at: Date.now(), data };
    return data;
  }
}

/** Offline feed for the browser demo and tests: a handful of well-known public advisories. */
export class DemoVulnFeed implements VulnFeed {
  readonly name = "Demo feed (offline sample)";
  static readonly ADVISORIES: (Advisory & { match: { name: string; below: string } })[] = [
    { match: { name: "org.apache.logging.log4j:log4j-core", below: "2.17.1" }, advisoryId: "GHSA-jfh8-c2jp-5v3q", cveId: "CVE-2021-44228", summary: "Remote code execution in Log4j via JNDI lookups (Log4Shell)", severity: "critical", cvss: 10, publishedAt: "2021-12-10T00:00:00Z", fixedVersion: "2.17.1", url: "https://osv.dev/vulnerability/GHSA-jfh8-c2jp-5v3q" },
    { match: { name: "lodash", below: "4.17.21" }, advisoryId: "GHSA-35jh-r3h4-6jhm", cveId: "CVE-2021-23337", summary: "Command injection in lodash template", severity: "high", cvss: 7.2, publishedAt: "2021-02-15T00:00:00Z", fixedVersion: "4.17.21", url: "https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm" },
    { match: { name: "openssl", below: "3.0.7" }, advisoryId: "OSV-DEMO-OPENSSL-3602", cveId: "CVE-2022-3602", summary: "X.509 email address buffer overflow in OpenSSL 3.0", severity: "high", cvss: 7.5, publishedAt: "2022-11-01T00:00:00Z", fixedVersion: "3.0.7", url: "https://osv.dev/vulnerability/CVE-2022-3602" },
    { match: { name: "minimist", below: "1.2.6" }, advisoryId: "GHSA-xvch-5gv4-984h", cveId: "CVE-2021-44906", summary: "Prototype pollution in minimist", severity: "critical", cvss: 9.8, publishedAt: "2022-03-17T00:00:00Z", fixedVersion: "1.2.6", url: "https://osv.dev/vulnerability/GHSA-xvch-5gv4-984h" },
  ];
  async query(components: FeedComponent[]) {
    const out = new Map<string, Advisory[]>();
    for (const c of components) {
      const name = c.purl ? decodeURIComponent(c.purl.replace(/^pkg:[^/]+\//, "").replace(/@[^@]*$/, "")).replace("/", ":") : c.name;
      const version = c.version ?? /@([^@?#]+)/.exec(c.purl ?? "")?.[1] ?? null;
      out.set(c.id, DemoVulnFeed.ADVISORIES.filter((a) => (a.match.name === name || a.match.name === c.name) && version !== null && compareVersions(version, a.match.below) < 0).map(({ match: _m, ...a }) => a));
    }
    return out;
  }
  async knownExploited() {
    return new Map([["CVE-2021-44228", { cveId: "CVE-2021-44228", dateAdded: "2021-12-10", dueDate: "2021-12-24" }]]);
  }
}

/** Loose dotted-version comparison (numeric parts first). Good enough for the demo feed. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.\-+]/), pb = b.split(/[.\-+]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? "0", y = pb[i] ?? "0";
    const nx = Number(x), ny = Number(y);
    const d = !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}

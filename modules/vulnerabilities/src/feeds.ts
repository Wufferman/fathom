import { severityFromScore, cvss3BaseScore, type Severity } from "./cvss.js";

/** A watched software component as sent to a feed. */
export interface FeedComponent {
  id: string;
  ecosystem: string | null;
  name: string;
  version: string | null;
  purl: string | null;
  /** CPE 2.3 name for products without a package (PostgreSQL, nginx, …); checked against the NVD. */
  cpe?: string | null;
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

export interface KevEntry {
  cveId: string;
  dateAdded: string;
  dueDate: string | null;
}

/** Source of vulnerability data. Injected by the runtime as kernel service "vulnFeed". */
export interface VulnFeed {
  readonly name: string;
  /**
   * Advisories per component id. A component missing from the map was not checked (the feed
   * cannot check it, or the lookup failed): its open findings are left as they are.
   */
  query(components: FeedComponent[]): Promise<Map<string, Advisory[]>>;
  /** CISA Known Exploited Vulnerabilities catalogue, keyed by CVE id. */
  knownExploited?(): Promise<Map<string, KevEntry>>;
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/** Map our ecosystem codes to OSV ecosystem names. */
export const OSV_ECOSYSTEMS: Record<string, string> = {
  npm: "npm",
  pypi: "PyPI",
  maven: "Maven",
  nuget: "NuGet",
  go: "Go",
  cargo: "crates.io",
  packagist: "Packagist",
  rubygems: "RubyGems",
  debian: "Debian",
  alpine: "Alpine",
  ubuntu: "Ubuntu",
};

interface OsvVuln {
  id: string;
  summary?: string;
  details?: string;
  aliases?: string[];
  published?: string;
  severity?: { type: string; score: string }[];
  database_specific?: { severity?: string };
  affected?: {
    package?: { name?: string; ecosystem?: string; purl?: string };
    ranges?: { events?: Record<string, string>[] }[];
    database_specific?: { severity?: string };
  }[];
  references?: { type?: string; url: string }[];
}

/** purl types OSV.dev understands; others (e.g. pkg:docker) would fail the whole batch. */
export const OSV_PURL_TYPES = new Set([
  "npm",
  "pypi",
  "maven",
  "nuget",
  "golang",
  "cargo",
  "composer",
  "gem",
  "deb",
  "apk",
  "hex",
  "pub",
  "swift",
  "cocoapods",
]);
const purlType = (purl: string | null | undefined) =>
  purl ? (/^pkg:([^/]+)\//.exec(purl)?.[1]?.toLowerCase() ?? null) : null;
export const osvCanCheck = (c: FeedComponent) =>
  c.purl
    ? OSV_PURL_TYPES.has(purlType(c.purl) ?? "")
    : !!(c.ecosystem && OSV_ECOSYSTEMS[c.ecosystem] && c.version);
export const nvdCanCheck = (c: FeedComponent) =>
  !!c.cpe && /^cpe:2\.3:[aho]:[^:]+:[^:]+:[^:*-][^:]*:/.test(c.cpe);
/** Whether any built-in feed can check this component automatically. */
export const feedCanCheck = (c: FeedComponent) => osvCanCheck(c) || nvdCanCheck(c);

const LABEL_SEVERITY: Record<string, Severity> = {
  CRITICAL: "critical",
  HIGH: "high",
  MODERATE: "medium",
  MEDIUM: "medium",
  LOW: "low",
};

/** Convert an OSV record into an Advisory for the given component. Exported for tests. */
export function advisoryFromOsv(v: OsvVuln, c: FeedComponent): Advisory {
  const vector = v.severity?.find((s) => s.type === "CVSS_V3")?.score;
  const score = vector ? cvss3BaseScore(vector) : null;
  const label =
    v.database_specific?.severity ??
    v.affected?.find((a) => a.database_specific?.severity)?.database_specific?.severity;
  const severity =
    score !== null ? severityFromScore(score) : (LABEL_SEVERITY[(label ?? "").toUpperCase()] ?? "unknown");
  const affected =
    v.affected?.find(
      (a) => a.package?.name === c.name || (c.purl && a.package?.purl && c.purl.startsWith(a.package.purl)),
    ) ?? v.affected?.[0];
  const fixed = affected?.ranges?.flatMap((r) => r.events ?? []).find((e) => e.fixed)?.fixed ?? null;
  const cve = [v.id, ...(v.aliases ?? [])].find((x) => /^CVE-\d{4}-\d+$/.test(x));
  const url =
    v.references?.find((r) => r.type === "ADVISORY")?.url ??
    v.references?.[0]?.url ??
    `https://osv.dev/vulnerability/${encodeURIComponent(v.id)}`;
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
      if (new URL(u).protocol !== "https:" || !OsvFeed.HOSTS.includes(host))
        throw new Error(`Feed host not allowed: ${host}`);
      return base(u, { ...i, signal: AbortSignal.timeout(timeout), redirect: "error" });
    };
    this.osvUrl = opts.osvUrl ?? "https://api.osv.dev";
    this.kevUrl =
      opts.kevUrl ?? "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";
  }
  private readonly osvUrl: string;
  private readonly kevUrl: string;

  async query(components: FeedComponent[]): Promise<Map<string, Advisory[]>> {
    const out = new Map<string, Advisory[]>();
    const queryable = components.filter(osvCanCheck);
    const details = new Map<string, OsvVuln>();
    for (let i = 0; i < queryable.length; i += 1000) {
      const chunk = queryable.slice(i, i + 1000);
      const queries = chunk.map((c) =>
        c.purl
          ? { package: { purl: c.purl } }
          : { package: { name: c.name, ecosystem: OSV_ECOSYSTEMS[c.ecosystem!] }, version: c.version },
      );
      const res = await this.f(`${this.osvUrl}/v1/querybatch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ queries }),
      });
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
    const body = (await res.json()) as {
      vulnerabilities: { cveID: string; dateAdded: string; dueDate?: string }[];
    };
    const data = new Map(
      body.vulnerabilities.map((v) => [
        v.cveID,
        { cveId: v.cveID, dateAdded: v.dateAdded, dueDate: v.dueDate ?? null },
      ]),
    );
    this.kevCache = { at: Date.now(), data };
    return data;
  }
}

interface NvdCpeMatch {
  vulnerable?: boolean;
  criteria: string;
  versionStartIncluding?: string;
  versionStartExcluding?: string;
  versionEndIncluding?: string;
  versionEndExcluding?: string;
}
interface NvdCve {
  id: string;
  published?: string;
  vulnStatus?: string;
  descriptions?: { lang: string; value: string }[];
  metrics?: Record<string, { cvssData?: { baseScore?: number; baseSeverity?: string } }[] | undefined>;
  configurations?: { nodes?: { cpeMatch?: NvdCpeMatch[] }[] }[];
}

const cpeParts = (cpe: string) => cpe.split(":");
const isAny = (v: string | undefined) => !v || v === "*" || v === "-";

/** Whether one NVD match criterion covers this vendor/product/version. Exported for tests. */
export function cpeMatches(m: NvdCpeMatch, vendor: string, product: string, version: string): boolean {
  if (m.vulnerable === false) return false;
  const [, , , v, p, ver] = cpeParts(m.criteria);
  if (v !== vendor || p !== product) return false;
  const ranged =
    m.versionStartIncluding || m.versionStartExcluding || m.versionEndIncluding || m.versionEndExcluding;
  if (!ranged) return isAny(ver) ? false : compareVersions(version, ver!) === 0;
  if (m.versionStartIncluding && compareVersions(version, m.versionStartIncluding) < 0) return false;
  if (m.versionStartExcluding && compareVersions(version, m.versionStartExcluding) <= 0) return false;
  if (m.versionEndIncluding && compareVersions(version, m.versionEndIncluding) > 0) return false;
  if (m.versionEndExcluding && compareVersions(version, m.versionEndExcluding) >= 0) return false;
  return true;
}

/** Convert an NVD CVE into an Advisory for vendor/product/version, or null when it does not apply. */
export function advisoryFromNvd(
  cve: NvdCve,
  vendor: string,
  product: string,
  version: string,
): Advisory | null {
  const matches = (cve.configurations ?? []).flatMap((c) => c.nodes ?? []).flatMap((n) => n.cpeMatch ?? []);
  const hit = matches.filter((m) => cpeMatches(m, vendor, product, version));
  if (!hit.length || cve.vulnStatus === "Rejected") return null;
  const metric = ["cvssMetricV40", "cvssMetricV31", "cvssMetricV30", "cvssMetricV2"]
    .map((k) => cve.metrics?.[k]?.[0]?.cvssData)
    .find((x) => x?.baseScore !== undefined);
  const score = metric?.baseScore ?? null;
  const severity =
    score !== null
      ? severityFromScore(score)
      : (LABEL_SEVERITY[(metric?.baseSeverity ?? "").toUpperCase()] ?? "unknown");
  return {
    advisoryId: cve.id,
    cveId: cve.id,
    summary: (cve.descriptions?.find((d) => d.lang === "en")?.value ?? "").split("\n")[0]!.slice(0, 300),
    severity,
    cvss: score,
    publishedAt: cve.published ?? null,
    fixedVersion: hit.map((m) => m.versionEndExcluding).find(Boolean) ?? null,
    url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cve.id)}`,
  };
}

/**
 * The NVD (NIST) CVE API 2.0, for server products identified by CPE (databases, web servers,
 * runtimes), which OSV.dev does not cover. All CVEs of a product are fetched once per check and
 * matched locally against each component's version, so versions inside a range are found.
 * Without an API key the NVD allows 5 requests per 30 s; requests are spaced to respect that.
 */
export class NvdFeed implements VulnFeed {
  readonly name = "NVD";
  static readonly HOSTS = ["services.nvd.nist.gov"];
  private readonly f: FetchFn;
  private readonly url: string;
  private readonly apiKey: string | null;
  private readonly delayMs: number;
  private last = 0;
  constructor(
    opts: {
      fetch?: FetchFn;
      url?: string;
      apiKey?: string | null;
      timeoutMs?: number;
      delayMs?: number;
    } = {},
  ) {
    const base = opts.fetch ?? ((u, i) => fetch(u, i));
    const timeout = opts.timeoutMs ?? 60_000;
    this.f = (u, i) => {
      const host = new URL(u).hostname;
      if (new URL(u).protocol !== "https:" || !NvdFeed.HOSTS.includes(host))
        throw new Error(`Feed host not allowed: ${host}`);
      return base(u, { ...i, signal: AbortSignal.timeout(timeout), redirect: "error" });
    };
    this.url = opts.url ?? "https://services.nvd.nist.gov/rest/json/cves/2.0";
    this.apiKey = opts.apiKey ?? null;
    this.delayMs = opts.delayMs ?? (this.apiKey ? 700 : 6500);
  }

  private async get(url: string): Promise<Response> {
    const wait = this.last + this.delayMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.last = Date.now();
    return this.f(url, { headers: this.apiKey ? { apiKey: this.apiKey } : {} });
  }

  /** Every CVE recorded for vendor:product (paged, 2000 per page). */
  private async product(part: string, vendor: string, product: string): Promise<NvdCve[]> {
    const out: NvdCve[] = [];
    const match = encodeURIComponent(`cpe:2.3:${part}:${vendor}:${product}`);
    for (let start = 0, total = 1; start < total; start += 2000) {
      const res = await this.get(
        `${this.url}?virtualMatchString=${match}&noRejected&resultsPerPage=2000&startIndex=${start}`,
      );
      if (!res.ok) throw new Error(`NVD query failed (${res.status})`);
      const body = (await res.json()) as { totalResults: number; vulnerabilities: { cve: NvdCve }[] };
      total = body.totalResults;
      out.push(...body.vulnerabilities.map((v) => v.cve));
      if (!body.vulnerabilities.length) break;
    }
    return out;
  }

  async query(components: FeedComponent[]): Promise<Map<string, Advisory[]>> {
    const out = new Map<string, Advisory[]>();
    const byProduct = new Map<string, FeedComponent[]>();
    for (const c of components.filter(nvdCanCheck)) {
      const [, , part, vendor, product] = cpeParts(c.cpe!);
      const key = `${part}:${vendor}:${product}`;
      byProduct.set(key, [...(byProduct.get(key) ?? []), c]);
    }
    for (const [key, comps] of byProduct) {
      const [part, vendor, product] = key.split(":") as [string, string, string];
      let cves: NvdCve[];
      try {
        cves = await this.product(part, vendor, product);
      } catch {
        continue; // not checked this time; findings are kept as they are
      }
      for (const c of comps) {
        const version = cpeParts(c.cpe!)[5]!;
        out.set(
          c.id,
          cves.map((v) => advisoryFromNvd(v, vendor, product, version)).filter((a): a is Advisory => !!a),
        );
      }
    }
    return out;
  }
}

/** Several feeds as one: results are merged per component (the same CVE once). */
export class CombinedFeed implements VulnFeed {
  readonly name: string;
  constructor(private readonly feeds: VulnFeed[]) {
    this.name = feeds.map((f) => f.name).join(" + ");
  }
  async query(components: FeedComponent[]): Promise<Map<string, Advisory[]>> {
    const out = new Map<string, Advisory[]>();
    for (const feed of this.feeds)
      for (const [id, list] of await feed.query(components)) {
        const prev = out.get(id) ?? [];
        out.set(id, [...prev, ...list.filter((a) => !prev.some((p) => p.cveId === a.cveId))]);
      }
    return out;
  }
  async knownExploited(): Promise<Map<string, KevEntry>> {
    for (const f of this.feeds) if (f.knownExploited) return f.knownExploited();
    return new Map();
  }
}

/** Offline feed for the browser demo and tests: a handful of well-known public advisories. */
export class DemoVulnFeed implements VulnFeed {
  readonly name = "Demo feed (offline sample)";
  static readonly ADVISORIES: (Advisory & { match: { name: string; below: string } })[] = [
    {
      match: { name: "org.apache.logging.log4j:log4j-core", below: "2.17.1" },
      advisoryId: "GHSA-jfh8-c2jp-5v3q",
      cveId: "CVE-2021-44228",
      summary: "Remote code execution in Log4j via JNDI lookups (Log4Shell)",
      severity: "critical",
      cvss: 10,
      publishedAt: "2021-12-10T00:00:00Z",
      fixedVersion: "2.17.1",
      url: "https://osv.dev/vulnerability/GHSA-jfh8-c2jp-5v3q",
    },
    {
      match: { name: "lodash", below: "4.17.21" },
      advisoryId: "GHSA-35jh-r3h4-6jhm",
      cveId: "CVE-2021-23337",
      summary: "Command injection in lodash template",
      severity: "high",
      cvss: 7.2,
      publishedAt: "2021-02-15T00:00:00Z",
      fixedVersion: "4.17.21",
      url: "https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm",
    },
    {
      match: { name: "openssl", below: "3.0.7" },
      advisoryId: "OSV-DEMO-OPENSSL-3602",
      cveId: "CVE-2022-3602",
      summary: "X.509 email address buffer overflow in OpenSSL 3.0",
      severity: "high",
      cvss: 7.5,
      publishedAt: "2022-11-01T00:00:00Z",
      fixedVersion: "3.0.7",
      url: "https://osv.dev/vulnerability/CVE-2022-3602",
    },
    {
      match: { name: "postgresql", below: "16.5" },
      advisoryId: "CVE-2024-10979",
      cveId: "CVE-2024-10979",
      summary: "PostgreSQL PL/Perl environment variable changes can lead to code execution",
      severity: "high",
      cvss: 8.8,
      publishedAt: "2024-11-14T00:00:00Z",
      fixedVersion: "16.5",
      url: "https://nvd.nist.gov/vuln/detail/CVE-2024-10979",
    },
    {
      match: { name: "minimist", below: "1.2.6" },
      advisoryId: "GHSA-xvch-5gv4-984h",
      cveId: "CVE-2021-44906",
      summary: "Prototype pollution in minimist",
      severity: "critical",
      cvss: 9.8,
      publishedAt: "2022-03-17T00:00:00Z",
      fixedVersion: "1.2.6",
      url: "https://osv.dev/vulnerability/GHSA-xvch-5gv4-984h",
    },
  ];
  async query(components: FeedComponent[]) {
    const out = new Map<string, Advisory[]>();
    for (const c of components) {
      const name = c.purl
        ? decodeURIComponent(c.purl.replace(/^pkg:[^/]+\//, "").replace(/@[^@]*$/, "")).replace("/", ":")
        : c.name;
      const version = c.version ?? /@([^@?#]+)/.exec(c.purl ?? "")?.[1] ?? null;
      const product = c.cpe ? c.cpe.split(":")[4] : null;
      out.set(
        c.id,
        DemoVulnFeed.ADVISORIES.filter(
          (a) =>
            (a.match.name === name || a.match.name === c.name || a.match.name === product) &&
            version !== null &&
            compareVersions(version, a.match.below) < 0,
        ).map(({ match: _m, ...a }) => a),
      );
    }
    return out;
  }
  async knownExploited() {
    return new Map([
      ["CVE-2021-44228", { cveId: "CVE-2021-44228", dateAdded: "2021-12-10", dueDate: "2021-12-24" }],
    ]);
  }
}

/** Loose dotted-version comparison (numeric parts first). Good enough for the demo feed. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.\-+]/),
    pb = b.split(/[.\-+]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? "0",
      y = pb[i] ?? "0";
    const nx = Number(x),
      ny = Number(y);
    const d = !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y);
    if (d !== 0) return Math.sign(d);
  }
  return 0;
}

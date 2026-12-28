import { describe, expect, it } from "vitest";
import { cvss3BaseScore, severityFromScore } from "../src/cvss.js";
import {
  CombinedFeed,
  DemoVulnFeed,
  NvdFeed,
  OsvFeed,
  advisoryFromNvd,
  advisoryFromOsv,
  compareVersions,
  cpeMatches,
  feedCanCheck,
} from "../src/feeds.js";
import { componentKey, componentsFromSbom } from "../src/index.js";
import { ArchlensSource } from "../src/sources.js";

describe("CVSS v3 base score", () => {
  it.each([
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H", 10],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", 9.8],
    ["CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H", 7.8],
    ["CVSS:3.0/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", 6.1],
    ["CVSS:3.1/AV:N/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N", 2],
    ["CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N", 0],
  ])("%s → %s", (v, score) => expect(cvss3BaseScore(v)).toBe(score));
  it("rejects malformed vectors", () => {
    expect(cvss3BaseScore("CVSS:4.0/AV:N")).toBeNull();
    expect(cvss3BaseScore("CVSS:3.1/AV:X/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H")).toBeNull();
  });
  it("maps scores to severities", () => {
    expect([9.8, 7, 4, 0.1, 0, null].map(severityFromScore)).toEqual([
      "critical",
      "high",
      "medium",
      "low",
      "unknown",
      "unknown",
    ]);
  });
});

const comp = { id: "c1", ecosystem: "npm", name: "lodash", version: "4.17.20", purl: null };
const osvRecord = {
  id: "GHSA-35jh-r3h4-6jhm",
  summary: "Command injection in lodash",
  aliases: ["CVE-2021-23337"],
  published: "2021-02-15T00:00:00Z",
  severity: [{ type: "CVSS_V3", score: "CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H" }],
  affected: [
    {
      package: { name: "lodash", ecosystem: "npm" },
      ranges: [{ events: [{ introduced: "0" }, { fixed: "4.17.21" }] }],
    },
  ],
  references: [{ type: "ADVISORY", url: "https://nvd.nist.gov/vuln/detail/CVE-2021-23337" }],
};

describe("OSV feed", () => {
  it("converts OSV records", () => {
    const a = advisoryFromOsv(osvRecord, comp);
    expect(a).toMatchObject({
      cveId: "CVE-2021-23337",
      advisoryId: "GHSA-35jh-r3h4-6jhm",
      severity: "high",
      cvss: 7.2,
      fixedVersion: "4.17.21",
    });
    expect(
      advisoryFromOsv({ id: "PYSEC-1", database_specific: { severity: "MODERATE" } }, comp).severity,
    ).toBe("medium");
  });

  it("queries in batch, fetches details once and reads KEV", async () => {
    const calls: string[] = [];
    const f = async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/v1/querybatch")) {
        const body = JSON.parse(String(init!.body));
        expect(body.queries[0]).toEqual({
          package: { name: "lodash", ecosystem: "npm" },
          version: "4.17.20",
        });
        expect(body.queries[1]).toEqual({ package: { purl: "pkg:npm/lodash@4.17.19" } });
        return Response.json({
          results: [{ vulns: [{ id: osvRecord.id }] }, { vulns: [{ id: osvRecord.id }] }],
        });
      }
      if (url.includes("/v1/vulns/")) return Response.json(osvRecord);
      if (url.includes("cisa.gov"))
        return Response.json({
          vulnerabilities: [{ cveID: "CVE-2021-44228", dateAdded: "2021-12-10", dueDate: "2021-12-24" }],
        });
      return new Response("nope", { status: 404 });
    };
    const feed = new OsvFeed({ fetch: f });
    const r = await feed.query([
      comp,
      { id: "c2", ecosystem: null, name: "lodash", version: null, purl: "pkg:npm/lodash@4.17.19" },
      { id: "c3", ecosystem: "other", name: "x", version: "1", purl: null },
    ]);
    expect(r.get("c1")?.[0]?.cveId).toBe("CVE-2021-23337");
    expect(r.get("c2")).toHaveLength(1);
    expect(r.has("c3")).toBe(false); // unsupported ecosystem without purl is skipped
    expect(calls.filter((c) => c.includes("/v1/vulns/"))).toHaveLength(1);
    expect((await feed.knownExploited()).get("CVE-2021-44228")?.dueDate).toBe("2021-12-24");
  });

  it("refuses hosts outside the fixed allowlist", async () => {
    const feed = new OsvFeed({ osvUrl: "https://169.254.169.254", fetch: async () => Response.json({}) });
    await expect(feed.query([comp])).rejects.toThrow(/not allowed/);
    const http = new OsvFeed({ osvUrl: "http://api.osv.dev", fetch: async () => Response.json({}) });
    await expect(http.query([comp])).rejects.toThrow(/not allowed/);
  });
});

describe("demo feed and SBOMs", () => {
  it("matches by name and version", async () => {
    const r = await new DemoVulnFeed().query([
      {
        id: "a",
        ecosystem: "maven",
        name: "org.apache.logging.log4j:log4j-core",
        version: "2.14.1",
        purl: null,
      },
      { id: "b", ecosystem: "npm", name: "lodash", version: "4.17.21", purl: null },
      { id: "c", ecosystem: "npm", name: "minimist", version: null, purl: "pkg:npm/minimist@1.2.5" },
    ]);
    expect(r.get("a")?.[0]?.cveId).toBe("CVE-2021-44228");
    expect(r.get("b")).toEqual([]);
    expect(r.get("c")?.[0]?.cveId).toBe("CVE-2021-44906");
    expect(compareVersions("2.14.1", "2.17.1")).toBeLessThan(0);
    expect(compareVersions("10.0", "9.9")).toBeGreaterThan(0);
  });

  it("parses CycloneDX (nested) and SPDX", () => {
    const cdx = componentsFromSbom({
      bomFormat: "CycloneDX",
      components: [
        {
          name: "log4j-core",
          group: "org.apache.logging.log4j",
          version: "2.14.1",
          purl: "pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1",
          components: [{ name: "lodash", version: "4.17.20", purl: "pkg:npm/lodash@4.17.20" }],
        },
      ],
    });
    expect(cdx).toMatchObject([
      {
        name: "org.apache.logging.log4j:log4j-core",
        version: "2.14.1",
        purl: "pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1",
        ecosystem: "maven",
        cpe: null,
        object: null,
      },
      { name: "lodash", version: "4.17.20", purl: "pkg:npm/lodash@4.17.20", ecosystem: "npm" },
    ]);
    const spdx = componentsFromSbom({
      spdxVersion: "SPDX-2.3",
      packages: [
        {
          name: "requests",
          versionInfo: "2.31.0",
          externalRefs: [{ referenceType: "purl", referenceLocator: "pkg:pypi/requests@2.31.0" }],
        },
      ],
    });
    expect(spdx[0]).toMatchObject({ name: "requests", ecosystem: "pypi" });
    expect(() => componentsFromSbom({ foo: 1 })).toThrow(/Unsupported SBOM/);
  });
});

describe("NVD feed (CPE)", () => {
  const cve = (id: string, matches: Record<string, unknown>[], score = 8.8) => ({
    id,
    published: "2024-11-14T00:00:00Z",
    descriptions: [{ lang: "en", value: `${id} summary` }],
    metrics: { cvssMetricV31: [{ cvssData: { baseScore: score, baseSeverity: "HIGH" } }] },
    configurations: [{ nodes: [{ cpeMatch: matches }] }],
  });
  const pg = "cpe:2.3:a:postgresql:postgresql:*:*:*:*:*:*:*:*";

  it("matches versions inside ranges and exact versions", () => {
    expect(
      cpeMatches(
        { vulnerable: true, criteria: pg, versionStartIncluding: "16.0", versionEndExcluding: "16.5" },
        "postgresql",
        "postgresql",
        "16.2",
      ),
    ).toBe(true);
    expect(
      cpeMatches(
        { vulnerable: true, criteria: pg, versionStartIncluding: "16.0", versionEndExcluding: "16.5" },
        "postgresql",
        "postgresql",
        "16.5",
      ),
    ).toBe(false);
    expect(
      cpeMatches(
        { vulnerable: true, criteria: pg, versionEndIncluding: "15.9" },
        "postgresql",
        "postgresql",
        "16.2",
      ),
    ).toBe(false);
    expect(
      cpeMatches(
        { vulnerable: true, criteria: "cpe:2.3:a:postgresql:postgresql:16.2:*:*:*:*:*:*:*" },
        "postgresql",
        "postgresql",
        "16.2",
      ),
    ).toBe(true);
    expect(
      cpeMatches(
        { vulnerable: false, criteria: pg, versionEndExcluding: "99" },
        "postgresql",
        "postgresql",
        "16.2",
      ),
    ).toBe(false);
    expect(cpeMatches({ vulnerable: true, criteria: pg }, "postgresql", "postgresql", "16.2")).toBe(false); // "any version" alone is too broad
  });

  it("turns NVD records into advisories with the fixed version", () => {
    const a = advisoryFromNvd(
      cve("CVE-2024-10979", [
        { vulnerable: true, criteria: pg, versionStartIncluding: "16.0", versionEndExcluding: "16.5" },
      ]),
      "postgresql",
      "postgresql",
      "16.2",
    );
    expect(a).toMatchObject({
      cveId: "CVE-2024-10979",
      severity: "high",
      cvss: 8.8,
      fixedVersion: "16.5",
      url: "https://nvd.nist.gov/vuln/detail/CVE-2024-10979",
    });
  });

  it("fetches each product once, pages, matches locally and leaves failed products unchecked", async () => {
    const urls: string[] = [];
    const fetchFn = async (u: string) => {
      urls.push(u);
      if (u.includes("nginx")) return new Response("{}", { status: 503 });
      const start = Number(new URL(u).searchParams.get("startIndex"));
      const page =
        start === 0
          ? [cve("CVE-A", [{ vulnerable: true, criteria: pg, versionEndExcluding: "16.5" }])]
          : [cve("CVE-B", [{ vulnerable: true, criteria: pg, versionEndExcluding: "15.0" }])];
      return new Response(
        JSON.stringify({ totalResults: 2001, vulnerabilities: page.map((c) => ({ cve: c })) }),
      );
    };
    const feed = new NvdFeed({ fetch: fetchFn, delayMs: 0 });
    const comps = [
      {
        id: "a",
        ecosystem: null,
        name: "postgres",
        version: "16.2",
        purl: null,
        cpe: "cpe:2.3:a:postgresql:postgresql:16.2:*:*:*:*:*:*:*",
      },
      {
        id: "b",
        ecosystem: null,
        name: "postgres",
        version: "17.0",
        purl: null,
        cpe: "cpe:2.3:a:postgresql:postgresql:17.0:*:*:*:*:*:*:*",
      },
      {
        id: "c",
        ecosystem: null,
        name: "nginx",
        version: "1.27.0",
        purl: null,
        cpe: "cpe:2.3:a:f5:nginx:1.27.0:*:*:*:*:*:*:*",
      },
      { id: "d", ecosystem: "npm", name: "lodash", version: "4.17.20", purl: null },
    ];
    const r = await feed.query(comps);
    expect(urls.filter((u) => u.includes("postgresql"))).toHaveLength(2);
    expect(
      urls.every((u) =>
        u.startsWith("https://services.nvd.nist.gov/rest/json/cves/2.0?virtualMatchString=cpe%3A2.3%3Aa%3A"),
      ),
    ).toBe(true);
    expect(r.get("a")!.map((x) => x.cveId)).toEqual(["CVE-A"]);
    expect(r.get("b")).toEqual([]);
    expect(r.has("c")).toBe(false);
    expect(r.has("d")).toBe(false);
    await expect(
      new NvdFeed({ fetch: fetchFn, url: "https://evil.example/x", delayMs: 0 }).query([comps[0]!]),
    ).resolves.toEqual(new Map());
  });

  it("combines feeds and only sends OSV what it understands", async () => {
    const osvBodies: string[] = [];
    const osv = new OsvFeed({
      fetch: async (_u, i) => {
        osvBodies.push(String(i?.body));
        return new Response(JSON.stringify({ results: [{}] }));
      },
    });
    const nvd = {
      name: "NVD",
      query: async () =>
        new Map([
          [
            "img",
            [
              {
                advisoryId: "X",
                cveId: "CVE-X",
                summary: "",
                severity: "low" as const,
                cvss: null,
                publishedAt: null,
                fixedVersion: null,
                url: null,
              },
            ],
          ],
        ]),
    };
    const both = new CombinedFeed([osv, nvd]);
    expect(both.name).toBe("OSV.dev + CISA KEV + NVD");
    const r = await both.query([
      { id: "lib", ecosystem: "npm", name: "lodash", version: "4.17.21", purl: "pkg:npm/lodash@4.17.21" },
      {
        id: "img",
        ecosystem: "other",
        name: "postgres",
        version: "16.2",
        purl: "pkg:docker/library/postgres@16.2",
        cpe: "cpe:2.3:a:postgresql:postgresql:16.2:*:*:*:*:*:*:*",
      },
    ]);
    expect(osvBodies[0]).not.toContain("pkg:docker");
    expect(r.get("lib")).toEqual([]);
    expect(r.get("img")!.map((a) => a.cveId)).toEqual(["CVE-X"]);
    expect(
      feedCanCheck({
        id: "x",
        ecosystem: "other",
        name: "redis",
        version: null,
        purl: "pkg:docker/library/redis",
      }),
    ).toBe(false);
  });
});

describe("archlens source", () => {
  it("reads every landscape's SBOM from the configured host with the token", async () => {
    const seen: { url: string; auth?: string; redirect?: string }[] = [];
    const fetchFn = async (u: string, i?: RequestInit) => {
      seen.push({
        url: u,
        auth: (i?.headers as Record<string, string>)?.authorization,
        redirect: i?.redirect,
      });
      if (u.endsWith("/api/landscapes"))
        return new Response(
          JSON.stringify([
            { id: "l1", name: "Shop" },
            { id: "l2", name: "Broken" },
          ]),
        );
      if (u.includes("/l2/"))
        return new Response(JSON.stringify({ message: "rate limited" }), { status: 502 });
      return new Response(JSON.stringify({ bomFormat: "CycloneDX", components: [] }));
    };
    const src = new ArchlensSource({ url: "https://arch.example.com/", token: "t0k", fetch: fetchFn });
    const r = await src.fetch();
    expect(r.sboms.map((s) => s.name)).toEqual(["Shop"]);
    expect(r.errors[0]).toContain("Broken: archlens /api/landscapes/l2/sbom answered 502: rate limited");
    expect(seen.every((s) => s.auth === "Bearer t0k" && s.redirect === "error")).toBe(true);
    expect(src.name).toBe("archlens (arch.example.com)");
    const only = new ArchlensSource({
      url: "https://arch.example.com",
      landscapes: ["Shop"],
      fetch: fetchFn,
    });
    expect((await only.fetch()).sboms).toHaveLength(1);
  });

  it("reads archlens object properties and keeps identity across versions", () => {
    const [c] = componentsFromSbom({
      bomFormat: "CycloneDX",
      components: [
        {
          type: "library",
          group: "@acme",
          name: "ui",
          version: "1.0.0",
          purl: "pkg:npm/%40acme/ui@1.0.0",
          properties: [
            { name: "archlens:object-id", value: "o1" },
            { name: "archlens:object-name", value: "Web" },
            { name: "archlens:object-type", value: "app" },
          ],
        },
      ],
    });
    expect(c).toMatchObject({ name: "@acme/ui", object: { id: "o1", name: "Web", type: "app" } });
    expect(componentKey({ name: "x", purl: "pkg:npm/lodash@4.17.20" })).toBe(
      componentKey({ name: "x", purl: "pkg:npm/lodash@4.17.21" }),
    );
    expect(componentKey({ name: "x", cpe: "cpe:2.3:a:f5:nginx:1.27.0:*:*:*:*:*:*:*" })).toBe(
      "cpe:2.3:a:f5:nginx",
    );
  });
});

import { describe, expect, it } from "vitest";
import { cvss3BaseScore, severityFromScore } from "../src/cvss.js";
import { DemoVulnFeed, OsvFeed, advisoryFromOsv, compareVersions } from "../src/feeds.js";
import { componentsFromSbom } from "../src/index.js";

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
    expect([9.8, 7, 4, 0.1, 0, null].map(severityFromScore)).toEqual(["critical", "high", "medium", "low", "unknown", "unknown"]);
  });
});

const comp = { id: "c1", ecosystem: "npm", name: "lodash", version: "4.17.20", purl: null };
const osvRecord = {
  id: "GHSA-35jh-r3h4-6jhm",
  summary: "Command injection in lodash",
  aliases: ["CVE-2021-23337"],
  published: "2021-02-15T00:00:00Z",
  severity: [{ type: "CVSS_V3", score: "CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H" }],
  affected: [{ package: { name: "lodash", ecosystem: "npm" }, ranges: [{ events: [{ introduced: "0" }, { fixed: "4.17.21" }] }] }],
  references: [{ type: "ADVISORY", url: "https://nvd.nist.gov/vuln/detail/CVE-2021-23337" }],
};

describe("OSV feed", () => {
  it("converts OSV records", () => {
    const a = advisoryFromOsv(osvRecord, comp);
    expect(a).toMatchObject({ cveId: "CVE-2021-23337", advisoryId: "GHSA-35jh-r3h4-6jhm", severity: "high", cvss: 7.2, fixedVersion: "4.17.21" });
    expect(advisoryFromOsv({ id: "PYSEC-1", database_specific: { severity: "MODERATE" } }, comp).severity).toBe("medium");
  });

  it("queries in batch, fetches details once and reads KEV", async () => {
    const calls: string[] = [];
    const f = async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/v1/querybatch")) {
        const body = JSON.parse(String(init!.body));
        expect(body.queries[0]).toEqual({ package: { name: "lodash", ecosystem: "npm" }, version: "4.17.20" });
        expect(body.queries[1]).toEqual({ package: { purl: "pkg:npm/lodash@4.17.19" } });
        return Response.json({ results: [{ vulns: [{ id: osvRecord.id }] }, { vulns: [{ id: osvRecord.id }] }] });
      }
      if (url.includes("/v1/vulns/")) return Response.json(osvRecord);
      if (url.includes("cisa.gov")) return Response.json({ vulnerabilities: [{ cveID: "CVE-2021-44228", dateAdded: "2021-12-10", dueDate: "2021-12-24" }] });
      return new Response("nope", { status: 404 });
    };
    const feed = new OsvFeed({ fetch: f });
    const r = await feed.query([comp, { id: "c2", ecosystem: null, name: "lodash", version: null, purl: "pkg:npm/lodash@4.17.19" }, { id: "c3", ecosystem: "other", name: "x", version: "1", purl: null }]);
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
      { id: "a", ecosystem: "maven", name: "org.apache.logging.log4j:log4j-core", version: "2.14.1", purl: null },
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
    const cdx = componentsFromSbom({ bomFormat: "CycloneDX", components: [{ name: "log4j-core", group: "org.apache.logging.log4j", version: "2.14.1", purl: "pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1", components: [{ name: "lodash", version: "4.17.20", purl: "pkg:npm/lodash@4.17.20" }] }] });
    expect(cdx).toEqual([
      { name: "org.apache.logging.log4j:log4j-core", version: "2.14.1", purl: "pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1", ecosystem: "maven" },
      { name: "lodash", version: "4.17.20", purl: "pkg:npm/lodash@4.17.20", ecosystem: "npm" },
    ]);
    const spdx = componentsFromSbom({ spdxVersion: "SPDX-2.3", packages: [{ name: "requests", versionInfo: "2.31.0", externalRefs: [{ referenceType: "purl", referenceLocator: "pkg:pypi/requests@2.31.0" }] }] });
    expect(spdx[0]).toMatchObject({ name: "requests", ecosystem: "pypi" });
    expect(() => componentsFromSbom({ foo: 1 })).toThrow(/Unsupported SBOM/);
  });
});

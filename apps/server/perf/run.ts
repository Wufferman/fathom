/**
 * Performance benchmark (M12): 10,000 requirements and 5,000 risks.
 *
 *   pnpm --filter @fathom/server run perf            # SQLite file in the temp directory
 *   PERF_DB_URL=postgres://… pnpm … run perf           # any supported database (must be empty)
 *
 * Seeds through the real operations (with audit entries), then times the read paths users hit on large
 * installations, both in the kernel and over HTTP (JSON serialisation included). Exits 1 if a median exceeds
 * its budget. PERF_REPORT=<file> also writes the table as Markdown.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { SYSTEM_ACTOR, type FrameworkPack } from "@fathom/core";
import { buildApp } from "../src/app.js";
import { createRuntime } from "../src/runtime.js";
import { readConfig } from "../src/config.js";

const REQS = Number(process.env.PERF_REQUIREMENTS ?? 10_000);
const RISKS = Number(process.env.PERF_RISKS ?? 5_000);
const SECTIONS = 50;
const RUNS = 5;

// Deterministic PRNG (mulberry32) so runs are comparable.
let seed = 42;
const rand = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(a: T[]) => a[Math.floor(rand() * a.length)]!;

function bigPack(): FrameworkPack {
  const perSection = Math.ceil(REQS / SECTIONS);
  const tags = ["people", "process", "technology", "physical", "supplier", "privacy"];
  return {
    type: "framework",
    urn: "urn:fathom:perf:large",
    refId: "PERF",
    name: "Large organisation control catalogue (benchmark)",
    version: "1",
    packVersion: "1.0.0",
    copyright: "Synthetic benchmark data",
    license: "CC0-1.0",
    contentPolicy: "full-text",
    nodes: Array.from({ length: SECTIONS }, (_, s) => ({
      refId: `S${s + 1}`,
      title: `Section ${s + 1}`,
      kind: "section" as const,
      children: Array.from({ length: perSection }, (_, c) => ({
        refId: `S${s + 1}.${c + 1}`,
        title: `Control ${s + 1}.${c + 1} for benchmark purposes`,
        kind: "control" as const,
        tags: [pick(tags), pick(tags)],
      })),
    })),
  };
}

const budgetsMs: Record<string, number> = {
  "requirements.list (all frameworks)": 1500,
  "requirements.list (large framework)": 1500,
  "frameworks.list": 1500,
  "soa.get (large framework, 10k rows)": 3000,
  "depth.bulkPreview (framework)": 1500,
  "dashboard.get": 2000,
  "risk.list (5k)": 800,
  "risk.list search": 800,
  "requirements.get": 150,
  "checklist.get": 300,
  "HTTP GET /api/requirements": 2000,
  "HTTP GET /api/soa/:id": 4000,
  "HTTP GET /api/risks/risk": 1000,
  "HTTP GET /api/dashboard": 2500,
};

async function time<T>(fn: () => Promise<T>): Promise<{ ms: number; result: T }> {
  const t = performance.now();
  const result = await fn();
  return { ms: performance.now() - t, result };
}

const dir = mkdtempSync(join(tmpdir(), "fathom-perf-"));
const dbUrl = process.env.PERF_DB_URL ?? `sqlite:${join(dir, "perf.db")}`;
const cfg = { ...readConfig({}), dbUrl, vulnFeed: "off" as const };
const rt = await createRuntime(cfg, () => undefined);
const k = rt.kernel;
const call = <T = unknown>(op: string, input: Record<string, unknown> = {}) =>
  k.invoke<T>(op, input, SYSTEM_ACTOR);
const seedTimes: [string, number][] = [];
const step = async (label: string, fn: () => Promise<unknown>) => {
  const { ms } = await time(fn);
  seedTimes.push([label, ms]);
  console.log(`  ${label}: ${(ms / 1000).toFixed(1)} s`);
};

console.log(`Seeding ${REQS} requirements and ${RISKS} risks into ${dbUrl.replace(/\/\/.*@/, "//…@")}`);
await step("bootstrap + setup wizard (ISO/IEC 27001)", async () => {
  await k.invoke(
    "setup.bootstrap",
    { email: "perf@example.com", displayName: "Perf", password: "perf-password-1", orgName: "Perf A/S" },
    null,
  );
  await call("setup.complete", {
    orgName: "Perf A/S",
    templateId: "iso27001-lean",
    frameworks: ["urn:fathom:iso27001:2022"],
    modules: ["assets", "risks", "controls", "evidence"],
    defaultDepth: 2,
    language: "en",
  });
});
let fwId = "";
await step(`import framework pack (${REQS} controls)`, async () => {
  const r = await call<{ framework: { id: string } }>("frameworks.import", { pack: bigPack() });
  fwId = r.framework.id;
});
const reqs = (
  await call<{ id: string; assessable: boolean; frameworkId: string }[]>("requirements.list", {
    frameworkId: fwId,
  })
).filter((r) => r.assessable);
const userId = (await k.store.table("app_user").list())[0]!.id;
await step("set status/owner on 2,000 requirements", async () => {
  for (let i = 0; i < 2000; i++)
    await call("requirements.updateState", {
      id: reqs[(i * 5) % reqs.length]!.id,
      status: pick(["in_progress", "implemented"]),
      ownerId: userId,
    });
});
const assetIds: string[] = [];
await step("create 500 assets", async () => {
  for (let i = 0; i < 500; i++)
    assetIds.push(
      (
        await call<{ id: string }>("asset.create", {
          name: `Asset ${i}`,
          asset_type: pick(["information", "software", "hardware", "service", "people"]),
        })
      ).id,
    );
});
await step(`create ${RISKS} risks`, async () => {
  for (let i = 0; i < RISKS; i++) {
    const r = await call<{ id: string }>("risk.create", {
      title: `Risk ${i}: ${pick(["ransomware", "insider", "supplier outage", "data leak", "phishing"])} affecting ${pick(["finance", "R&D", "production", "sales"])}`,
      likelihood: 1 + Math.floor(rand() * 5),
      impact: 1 + Math.floor(rand() * 5),
    });
    await call("links.create", {
      fromType: "requirement",
      fromId: reqs[i % reqs.length]!.id,
      toType: "risk",
      toId: r.id,
      relation: "mitigates",
    });
  }
});
const linkCount = await k.store.table("link").count();
const auditCount = await k.store.table("audit_log").count();

const app = await buildApp(k, cfg);
await app
  .inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { email: "perf@example.com", password: "perf-password-1" },
  })
  .then((r) => {
    (globalThis as { cookie?: string }).cookie = String(r.headers["set-cookie"]).split(";")[0];
  });
const cookie = (globalThis as { cookie?: string }).cookie!;
const http = (url: string) => async () => {
  const r = await app.inject({ method: "GET", url, headers: { cookie } });
  if (r.statusCode !== 200) throw new Error(`${url}: ${r.statusCode} ${r.body.slice(0, 200)}`);
  return r.body.length;
};

const cases: [string, () => Promise<unknown>][] = [
  ["requirements.list (all frameworks)", () => call("requirements.list")],
  ["requirements.list (large framework)", () => call("requirements.list", { frameworkId: fwId })],
  ["frameworks.list", () => call("frameworks.list")],
  ["soa.get (large framework, 10k rows)", () => call("soa.get", { frameworkId: fwId })],
  ["depth.bulkPreview (framework)", () => call("depth.bulkPreview", { frameworkId: fwId, depth: 3 })],
  ["dashboard.get", () => call("dashboard.get")],
  ["risk.list (5k)", () => call("risk.list")],
  ["risk.list search", () => call("risk.list", { q: "ransomware" })],
  ["requirements.get", () => call("requirements.get", { id: reqs[123]!.id })],
  ["checklist.get", () => call("checklist.get")],
  ["HTTP GET /api/requirements", http("/api/requirements")],
  ["HTTP GET /api/soa/:id", http(`/api/soa/${fwId}`)],
  ["HTTP GET /api/risks/risk", http("/api/risks/risk")],
  ["HTTP GET /api/dashboard", http("/api/dashboard")],
];

const rows: { name: string; median: number; max: number; budget: number; ok: boolean }[] = [];
for (const [name, fn] of cases) {
  await fn(); // warm-up
  const ms: number[] = [];
  for (let i = 0; i < RUNS; i++) ms.push((await time(fn)).ms);
  ms.sort((a, b) => a - b);
  const median = ms[Math.floor(RUNS / 2)]!;
  const budget = budgetsMs[name] ?? Infinity;
  rows.push({ name, median, max: ms[RUNS - 1]!, budget, ok: median <= budget });
}
const verify = await time(() => call<{ ok: boolean; entries: number }>("auditLog.verify"));

const db = dbUrl.split(":")[0];
const lines = [
  `Dataset: ${reqs.length} requirements in the large framework (+ ISO/IEC 27001), ${RISKS} risks, ${linkCount} links, ${auditCount} audit entries. Database: ${db}. Node ${process.version}. Median of ${RUNS} runs after a warm-up.`,
  "",
  "| Operation | Median (ms) | Max (ms) | Budget (ms) | |",
  "| --- | ---: | ---: | ---: | --- |",
  ...rows.map(
    (r) =>
      `| ${r.name} | ${r.median.toFixed(0)} | ${r.max.toFixed(0)} | ${r.budget} | ${r.ok ? "ok" : "**over**"} |`,
  ),
  `| auditLog.verify (${verify.result.entries} entries, single run) | ${verify.ms.toFixed(0)} | | | ${verify.result.ok ? "chain ok" : "**broken**"} |`,
  "",
  "Seeding (through the API, one transaction and audit entry per change):",
  "",
  ...seedTimes.map(([l, ms]) => `- ${l}: ${(ms / 1000).toFixed(1)} s`),
];
console.log(`\n${lines.join("\n")}`);
if (process.env.PERF_REPORT) writeFileSync(process.env.PERF_REPORT, `${lines.join("\n")}\n`);
if (process.env.PERF_SERVE) {
  // Keep serving the seeded data (with the SPA from STATIC_DIR) for browser measurements; Ctrl+C to stop.
  await app.close();
  const served = await buildApp(k, { ...cfg, staticDir: process.env.STATIC_DIR ?? null });
  await served.listen({ port: Number(process.env.PERF_SERVE), host: "127.0.0.1" });
  console.log(
    `Serving the benchmark data on http://localhost:${process.env.PERF_SERVE} (perf@example.com / perf-password-1)`,
  );
  await new Promise(() => undefined);
}
await app.close();
await rt.close();
if (!process.env.PERF_DB_URL) rmSync(dir, { recursive: true, force: true });
const over = rows.filter((r) => !r.ok);
if (over.length) {
  console.error(`\nOver budget: ${over.map((r) => r.name).join(", ")}`);
  process.exit(1);
}

import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { hash, verify } from "@node-rs/argon2";
import { SYSTEM_ACTOR, SchemaRegistry, StaticConnectorHub, coreMigrations, type Kernel, type PasswordHasher } from "@fathom/core";
import { KyselyMigrationRunner, KyselyStore } from "@fathom/db";
import { createNodeDb } from "@fathom/db/node";
import { DemoConnector, connectGateway } from "@fathom/connector-sdk";
import { ALL_MODULES, createIsmsKernel, seedDemo } from "@fathom/registry";
import { DemoVulnFeed, OsvFeed } from "@fathom/module-vulnerabilities/feeds";
import type { ServerConfig } from "./config.js";

export const argon2Hasher: PasswordHasher = {
  // OWASP-recommended argon2id parameters (19 MiB, t=2, p=1)
  hash: (p) => hash(p, { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: 2 }),
  verify: async (h, p) => verify(h, p).catch(() => false),
};

export async function createRuntime(cfg: ServerConfig, log: (msg: string) => void = console.log): Promise<{ kernel: Kernel; close(): Promise<void>; hub: StaticConnectorHub }> {
  if (cfg.dbUrl.startsWith("sqlite:") && !cfg.dbUrl.includes(":memory:")) mkdirSync(dirname(cfg.dbUrl.slice(7)), { recursive: true });
  const { db, dialect } = await createNodeDb(cfg.dbUrl);
  const schema = new SchemaRegistry();
  schema.addMigrations(coreMigrations);
  for (const m of ALL_MODULES) schema.addMigrations(m.migrations);
  const store = new KyselyStore(db, schema, dialect);
  const migrator = new KyselyMigrationRunner(db, dialect);
  const hub = new StaticConnectorHub();
  if (cfg.demoConnector && cfg.staticDir) {
    const base = join(cfg.staticDir, "demo-files");
    hub.add(new DemoConnector("demo-qms", async (file) => {
      const p = normalize(join(base, file));
      if (!p.startsWith(base)) throw new Error("Invalid path");
      return new Blob([new Uint8Array(await readFile(p))]);
    }));
  }
  if (!cfg.autoMigrate) {
    const applied = await migrator.applied("core");
    if (!applied.length) throw new Error("Database not migrated and AUTO_MIGRATE=false");
  }
  const kernel = await createIsmsKernel({ store, migrator, runtime: "server", passwordHasher: argon2Hasher, connectors: hub, services: { ...vulnServices(cfg), brandingDefaults: cfg.branding } });
  if (cfg.seedDemo && (await store.table("app_user").count()) === 0) {
    log("Seeding demo data (Demo Audiometrics ApS)…");
    await seedDemo(kernel, { passwordHasher: argon2Hasher });
  }
  if (cfg.gatewayUrl && cfg.gatewayToken) {
    const attach = async (attempt = 1): Promise<void> => {
      try {
        const cs = await connectGateway({ baseUrl: cfg.gatewayUrl!, token: cfg.gatewayToken!, hmacSecret: cfg.gatewayHmacSecret ?? undefined });
        for (const c of cs) hub.add(c);
        log(`Connector gateway: ${cs.map((c) => c.id).join(", ") || "no connectors"}`);
      } catch (e) {
        if (attempt < 20) setTimeout(() => void attach(attempt + 1), Math.min(30000, 1000 * 2 ** attempt)).unref();
        else log(`Connector gateway unavailable: ${(e as Error).message}`);
      }
    };
    await attach();
  }
  // CVE watch: periodic check when the module is enabled and a feed is configured
  let vulnTimer: NodeJS.Timeout | null = null;
  if (cfg.vulnFeed !== "off") {
    vulnTimer = setInterval(() => {
      if (!kernel.isEnabled("vulnerabilities")) return;
      kernel
        .invoke<{ checked: number; created: number; resolved: number }>("vulns.check", {}, SYSTEM_ACTOR)
        .then((r) => log(`CVE watch: checked ${r.checked} components, ${r.created} new, ${r.resolved} resolved`))
        .catch((e: Error) => log(`CVE watch check failed: ${e.message}`));
    }, cfg.vulnCheckIntervalSec * 1000);
    vulnTimer.unref();
  }
  return {
    kernel,
    hub,
    close: async () => {
      if (vulnTimer) clearInterval(vulnTimer);
      await db.destroy();
    },
  };
}

function vulnServices(cfg: ServerConfig): Record<string, unknown> {
  if (cfg.vulnFeed === "osv") return { vulnFeed: new OsvFeed() };
  if (cfg.vulnFeed === "demo") return { vulnFeed: new DemoVulnFeed() };
  return {};
}

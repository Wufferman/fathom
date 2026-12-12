import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { hash, verify } from "@node-rs/argon2";
import { SchemaRegistry, StaticConnectorHub, coreMigrations, type Kernel, type PasswordHasher } from "@kestrel/core";
import { KyselyMigrationRunner, KyselyStore } from "@kestrel/db";
import { createNodeDb } from "@kestrel/db/node";
import { DemoConnector, connectGateway } from "@kestrel/connector-sdk";
import { ALL_MODULES, createIsmsKernel, seedDemo } from "@kestrel/registry";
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
  const kernel = await createIsmsKernel({ store, migrator, runtime: "server", passwordHasher: argon2Hasher, connectors: hub });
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
  return { kernel, hub, close: () => db.destroy() };
}

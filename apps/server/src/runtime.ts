import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import { hash, verify } from "@node-rs/argon2";
import {
  SchemaRegistry,
  StaticConnectorHub,
  coreMigrations,
  type Kernel,
  type PasswordHasher,
} from "@fathom/core";
import { KyselyMigrationRunner, KyselyStore } from "@fathom/db";
import { createNodeDb } from "@fathom/db/node";
import { DemoConnector, connectGateway } from "@fathom/connector-sdk";
import { ALL_MODULES, createIsmsKernel, seedDemo } from "@fathom/registry";
import { CombinedFeed, DemoVulnFeed, NvdFeed, OsvFeed } from "@fathom/module-vulnerabilities/feeds";
import { ArchlensSource, DemoSbomSource } from "@fathom/module-vulnerabilities/sources";
import { runVulnerabilityWatch } from "@fathom/module-vulnerabilities";
import { ServerNotifier } from "./notify.js";
import { FanOutNotifier, atriumServices } from "./atrium.js";
import type { ServerConfig } from "./config.js";

export const argon2Hasher: PasswordHasher = {
  // OWASP-recommended argon2id parameters (19 MiB, t=2, p=1)
  hash: (p) => hash(p, { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: 2 }),
  verify: async (h, p) => verify(h, p).catch(() => false),
};

export async function createRuntime(
  cfg: ServerConfig,
  log: (msg: string) => void = console.log,
): Promise<{ kernel: Kernel; close(): Promise<void>; hub: StaticConnectorHub }> {
  if (cfg.dbUrl.startsWith("sqlite:") && !cfg.dbUrl.includes(":memory:"))
    mkdirSync(dirname(cfg.dbUrl.slice(7)), { recursive: true });
  const { db, dialect } = await createNodeDb(cfg.dbUrl);
  const schema = new SchemaRegistry();
  schema.addMigrations(coreMigrations);
  for (const m of ALL_MODULES) schema.addMigrations(m.migrations);
  const store = new KyselyStore(db, schema, dialect);
  const migrator = new KyselyMigrationRunner(db, dialect);
  const hub = new StaticConnectorHub();
  if (cfg.demoConnector && cfg.staticDir) {
    const base = join(cfg.staticDir, "demo-files");
    hub.add(
      new DemoConnector("demo-qms", async (file) => {
        const p = normalize(join(base, file));
        if (!p.startsWith(base)) throw new Error("Invalid path");
        return new Blob([new Uint8Array(await readFile(p))]);
      }),
    );
  }
  if (!cfg.autoMigrate) {
    const applied = await migrator.applied("core");
    if (!applied.length) throw new Error("Database not migrated and AUTO_MIGRATE=false");
  }
  const fromAtrium = atriumServices(cfg);
  const services: Record<string, unknown> = { ...vulnServices(cfg), brandingDefaults: cfg.branding };
  if (fromAtrium.events) services.events = fromAtrium.events;
  if (fromAtrium.sbomSource && !services.sbomSource) services.sbomSource = fromAtrium.sbomSource;
  const kernel = await createIsmsKernel({
    store,
    migrator,
    runtime: "server",
    passwordHasher: argon2Hasher,
    connectors: hub,
    services,
  });
  const notifier = new ServerNotifier(cfg.notify, {
    publicUrl: cfg.publicUrl,
    productName: async () =>
      (await kernel.invoke<{ name?: string }>("branding.get", {}, null).catch(() => null))?.name ?? "Fathom",
  });
  const notifiers = [
    ...(notifier.channels.length ? [notifier] : []),
    ...(fromAtrium.notifier ? [fromAtrium.notifier] : []),
  ];
  if (notifiers.length)
    services.notifier = notifiers.length === 1 ? notifiers[0] : new FanOutNotifier(notifiers);
  if (cfg.seedDemo && (await store.table("app_user").count()) === 0) {
    log("Seeding demo data (Demo Audiometrics ApS)…");
    await seedDemo(kernel, { passwordHasher: argon2Hasher });
  }
  if (cfg.gatewayUrl && cfg.gatewayToken) {
    const attach = async (attempt = 1): Promise<void> => {
      try {
        const cs = await connectGateway({
          baseUrl: cfg.gatewayUrl!,
          token: cfg.gatewayToken!,
          hmacSecret: cfg.gatewayHmacSecret ?? undefined,
        });
        for (const c of cs) hub.add(c);
        log(`Connector gateway: ${cs.map((c) => c.id).join(", ") || "no connectors"}`);
      } catch (e) {
        if (attempt < 20)
          setTimeout(() => void attach(attempt + 1), Math.min(30000, 1000 * 2 ** attempt)).unref();
        else log(`Connector gateway unavailable: ${(e as Error).message}`);
      }
    };
    await attach();
  }
  // CVE watch: periodic round (refresh components from archlens, check, notify) when the module
  // is enabled and a feed is configured. The first round runs shortly after start.
  let vulnTimer: NodeJS.Timeout | null = null;
  if (cfg.vulnFeed !== "off") {
    const round = () => {
      if (!kernel.isEnabled("vulnerabilities")) return;
      runVulnerabilityWatch(kernel)
        .then(({ sync, check: r }) =>
          log(
            `CVE watch: ${sync ? `${sync.created} new and ${sync.updated} changed components from archlens${sync.errors.length ? ` (${sync.errors.join("; ")})` : ""}; ` : ""}checked ${r.checked}, ${r.created} new, ${r.resolved} resolved, ${r.notified} notified${"notifyError" in r ? ` (notification failed: ${String(r.notifyError)})` : ""}`,
          ),
        )
        .catch((e: Error) => log(`CVE watch failed: ${e.message}`));
    };
    vulnTimer = setInterval(round, cfg.vulnCheckIntervalSec * 1000);
    vulnTimer.unref();
    if (services.sbomSource && !(services.sbomSource instanceof DemoSbomSource))
      setTimeout(round, 60_000).unref();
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
  const out: Record<string, unknown> = {};
  if (cfg.vulnFeed === "osv")
    out.vulnFeed = cfg.vulnNvd
      ? new CombinedFeed([new OsvFeed(), new NvdFeed({ apiKey: cfg.nvdApiKey })])
      : new OsvFeed();
  if (cfg.vulnFeed === "demo") out.vulnFeed = new DemoVulnFeed();
  if (cfg.archlens) out.sbomSource = new ArchlensSource(cfg.archlens);
  else if (cfg.vulnFeed === "demo" && cfg.seedDemo) out.sbomSource = new DemoSbomSource();
  return out;
}

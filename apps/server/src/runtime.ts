import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";
import {
  SchemaRegistry,
  StaticConnectorHub,
  coreMigrations,
  deliverMail,
  mailSettings,
  publicAddress,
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
import { runPhishing } from "@fathom/module-phishing";
import { mailService } from "./mail-service.js";
import { ServerNotifier } from "./notify.js";
import { hashPassword, verifyPassword } from "./password.js";
import { FanOutNotifier, atriumServices } from "./atrium.js";
import type { ServerConfig } from "./config.js";

export const argon2Hasher: PasswordHasher = {
  hash: hashPassword,
  verify: verifyPassword,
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
  const services: Record<string, unknown> = {
    ...vulnServices(cfg),
    brandingDefaults: cfg.branding,
    mail: mailService(cfg),
  };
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
    publicUrl: () => publicAddress(kernel),
    mail: () => mailSettings(kernel),
    sendMail: (mail) => deliverMail(kernel, mail),
    productName: async () =>
      (await kernel.invoke<{ name?: string }>("branding.get", {}, null).catch(() => null))?.name ?? "Fathom",
  });
  services.notifier = fromAtrium.notifier ? new FanOutNotifier([notifier, fromAtrium.notifier]) : notifier;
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
  // Phishing training: sends the mails that are due and ends rounds, one pass at a time.
  let sending = false;
  const phishingTimer = setInterval(() => {
    if (sending) return;
    sending = true;
    runPhishing(kernel)
      .then((r) => {
        if (r.sent || r.failed) log(`Phishing training: ${r.sent} mails sent, ${r.failed} failed`);
      })
      .catch((e: Error) => log(`Phishing training failed: ${e.message}`))
      .finally(() => (sending = false));
  }, 60_000);
  phishingTimer.unref();
  return {
    kernel,
    hub,
    close: async () => {
      clearInterval(phishingTimer);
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

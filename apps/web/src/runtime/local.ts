import sqlWasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import {
  ApiError,
  AppError,
  SchemaRegistry,
  StaticConnectorHub,
  actorFromUser,
  coreMigrations,
  type Actor,
  type ApiClient,
  type Kernel,
  type UserRow,
} from "@fathom/core";
import { DemoConnector } from "@fathom/connector-sdk";
import { openBrowserStorage, type BrowserStorage } from "@fathom/storage-browser";
import { DemoVulnFeed } from "@fathom/module-vulnerabilities/feeds";
import { DemoSbomSource } from "@fathom/module-vulnerabilities/sources";
import { ALL_MODULES, DEMO_ADMIN_ID, createIsmsKernel, seedDemo } from "@fathom/registry";

const DB_NAME = "fathom-demo";
const ACTOR_KEY = "fathom-demo-actor";

/**
 * Demo runtime: the very same core services and Kysely migrations run in the browser against
 * SQLite (WASM) persisted to IndexedDB. The UI is identical to server mode.
 */
export class LocalApiClient implements ApiClient {
  readonly runtime = "local" as const;
  private actor: Actor | null = null;
  constructor(
    readonly kernel: Kernel,
    readonly storage: BrowserStorage,
  ) {}

  static async create(onProgress: (msg: string) => void): Promise<LocalApiClient> {
    const schema = new SchemaRegistry();
    schema.addMigrations(coreMigrations);
    for (const m of ALL_MODULES) schema.addMigrations(m.migrations);
    onProgress("Opening local database…");
    const storage = await openBrowserStorage({ name: DB_NAME, schema, wasmUrl: sqlWasmUrl });
    const base = import.meta.env.BASE_URL;
    const demo = new DemoConnector("demo-qms", async (file) => {
      const r = await fetch(`${base}demo-files/${file}`);
      if (!r.ok) throw new Error(`Sample file ${file} not found`);
      return r.blob();
    });
    const kernel = await createIsmsKernel({
      store: storage.store,
      migrator: storage.migrator,
      runtime: "local",
      connectors: new StaticConnectorHub([demo]),
      services: {
        vulnFeed: new DemoVulnFeed(),
        sbomSource: new DemoSbomSource(),
        brandingDefaults: buildBranding(),
      },
    });
    if (!storage.restored) {
      onProgress("Creating demo data for “Demo Audiometrics ApS”…");
      await seedDemo(kernel);
      await storage.persistNow();
    }
    const client = new LocalApiClient(kernel, storage);
    await client.loadActor();
    return client;
  }

  private async loadActor() {
    const id = localStorage.getItem(ACTOR_KEY) ?? DEMO_ADMIN_ID;
    const u =
      (await this.kernel.store.table<UserRow>("app_user").get(id)) ??
      (await this.kernel.store.table<UserRow>("app_user").get(DEMO_ADMIN_ID));
    this.actor = u ? actorFromUser(u) : null;
  }

  async switchUser(id: string) {
    localStorage.setItem(ACTOR_KEY, id);
    await this.loadActor();
  }

  async call<O>(op: string, input: Record<string, unknown> = {}): Promise<O> {
    try {
      const r = await this.kernel.invoke<O>(op, input, this.actor);
      if (op === "users.updateMe" || op === "users.update") await this.loadActor();
      // structuredClone keeps React Query from sharing mutable objects with the kernel
      return r === undefined ? r : (JSON.parse(JSON.stringify(r)) as O);
    } catch (e) {
      if (e instanceof AppError) throw new ApiError(e.code, e.message, e.status, e.details);
      throw e;
    }
  }

  async fetchContent(ref: { connectorId: string; externalId: string; versionId?: string | null }) {
    const c = this.kernel.connectors.get(ref.connectorId);
    if (!c) throw new ApiError("connector_unavailable", "Connector not available", 404);
    const r = await c.getContent({
      connectorId: ref.connectorId,
      externalId: ref.externalId,
      versionId: ref.versionId ?? "latest",
    });
    return {
      blob: await new Response(r.stream).blob().then((b) => new Blob([b], { type: r.mimeType })),
      mimeType: r.mimeType,
      fileName: r.fileName,
    };
  }

  async reset() {
    localStorage.removeItem(ACTOR_KEY);
    await this.storage.reset();
  }
}

/** Build-time white-labelling for the in-browser build (VITE_BRAND_* variables, see vite.config.ts). */
function buildBranding() {
  const env = import.meta.env;
  return {
    name: env.VITE_BRAND_NAME || undefined,
    tagline: env.VITE_BRAND_TAGLINE || undefined,
    accent: /^#[0-9a-fA-F]{6}$/.test(env.VITE_BRAND_ACCENT ?? "") ? env.VITE_BRAND_ACCENT : undefined,
    logo: env.VITE_BRAND_LOGO || undefined,
  };
}

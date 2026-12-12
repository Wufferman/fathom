import initSqlJs from "sql.js";
import { Kysely, SqliteDialect } from "kysely";
import type { SchemaRegistry } from "@kestrel/core";
import { KyselyMigrationRunner, KyselyStore } from "@kestrel/db";
import { SqlJsKyselyDatabase } from "./sqljs-database.js";
import { idbDelete, idbGet, idbSet } from "./idb.js";

export { SqlJsKyselyDatabase } from "./sqljs-database.js";
export { idbGet, idbSet, idbDelete } from "./idb.js";

export interface BrowserStorageOptions {
  /** IndexedDB database name. */
  name: string;
  schema: SchemaRegistry;
  /** URL of sql-wasm.wasm (bundled by Vite). */
  wasmUrl?: string;
  /** Disable IndexedDB persistence (tests / Node). */
  memoryOnly?: boolean;
  persistDelayMs?: number;
}

export interface BrowserStorage {
  store: KyselyStore;
  migrator: KyselyMigrationRunner;
  /** True when the database was loaded from IndexedDB (i.e. not a fresh install). */
  restored: boolean;
  persistNow(): Promise<void>;
  reset(): Promise<void>;
  exportBytes(): Uint8Array;
}

const KEY = "sqlite-image";

/** SQLite (WASM) persisted as a single image in IndexedDB; same Kysely store/migrations as the server. */
export async function openBrowserStorage(opts: BrowserStorageOptions): Promise<BrowserStorage> {
  const SQL = await initSqlJs(opts.wasmUrl ? { locateFile: () => opts.wasmUrl! } : undefined);
  const saved = opts.memoryOnly ? undefined : await idbGet<Uint8Array>(opts.name, KEY);
  const raw = saved ? new SQL.Database(saved) : new SQL.Database();
  const db = new Kysely<any>({ dialect: new SqliteDialect({ database: new SqlJsKyselyDatabase(raw) }) });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Promise<void> = Promise.resolve();
  const persistNow = async () => {
    if (opts.memoryOnly) return;
    if (timer) clearTimeout(timer);
    timer = undefined;
    const bytes = raw.export();
    pending = pending.then(() => idbSet(opts.name, KEY, bytes));
    await pending;
  };
  const schedule = () => {
    if (opts.memoryOnly) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void persistNow(), opts.persistDelayMs ?? 250);
  };
  if (typeof window !== "undefined")
    window.addEventListener("pagehide", () => {
      if (timer) void persistNow();
    });

  const hooks = { afterCommit: schedule };
  return {
    store: new KyselyStore(db, opts.schema, "sqlite", hooks),
    migrator: new KyselyMigrationRunner(db, "sqlite", hooks),
    restored: !!saved,
    persistNow,
    exportBytes: () => raw.export(),
    async reset() {
      if (timer) clearTimeout(timer);
      await db.destroy().catch(() => undefined);
      await idbDelete(opts.name);
    },
  };
}

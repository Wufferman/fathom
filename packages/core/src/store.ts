/** Storage port. Implemented by packages/db (Kysely: pg | mysql | sqlite | sqlite-wasm). */
export type Row = Record<string, unknown> & { id: string };

export type Where = Record<
  string,
  unknown | { in: unknown[] } | { ne: unknown } | { like: string } | { lt: unknown } | { gt: unknown }
>;

export interface ListOptions {
  orderBy?: { column: string; direction?: "asc" | "desc" }[];
  limit?: number;
  offset?: number;
}

export interface TableRepo<T extends Row = Row> {
  get(id: string): Promise<T | undefined>;
  find(where: Where): Promise<T | undefined>;
  list(where?: Where, opts?: ListOptions): Promise<T[]>;
  count(where?: Where): Promise<number>;
  insert(row: T): Promise<T>;
  insertMany(rows: T[]): Promise<void>;
  update(id: string, patch: Partial<T>): Promise<void>;
  delete(id: string): Promise<void>;
  deleteWhere(where: Where): Promise<number>;
}

export interface Store {
  table<T extends Row = Row>(name: string): TableRepo<T>;
  transaction<R>(fn: (store: Store) => Promise<R>): Promise<R>;
}

export interface MigrationRunner {
  /** Applies all not-yet-applied migrations for a module (recorded in module_migrations). */
  apply(moduleId: string, migrations: import("./schema.js").Migration[]): Promise<string[]>;
  applied(moduleId: string): Promise<string[]>;
  /** Development/testing only: drops tables created by the given migrations. Never used by module disable. */
  down?(moduleId: string, migrations: import("./schema.js").Migration[]): Promise<void>;
}

import { sql, type Kysely, type RawBuilder } from "kysely";
import {
  fullColumns,
  type ColumnSpec,
  type ListOptions,
  type Migration,
  type MigrationRunner,
  type Row,
  type SchemaRegistry,
  type Store,
  type TableRepo,
  type Where,
} from "@fathom/core";

export type DialectName = "postgres" | "mysql" | "sqlite";

export interface StoreHooks {
  /** Called after each committed top-level write (used by the browser runtime to persist to IndexedDB). */
  afterCommit?: () => void;
}

type AnyDb = Kysely<any>;

export class KyselyStore implements Store {
  constructor(
    readonly db: AnyDb,
    readonly schema: SchemaRegistry,
    readonly dialect: DialectName,
    private readonly hooks: StoreHooks = {},
    private readonly inTx = false,
  ) {}

  table<T extends Row = Row>(name: string): TableRepo<T> {
    return new KyselyTable<T>(this, name);
  }

  async transaction<R>(fn: (store: Store) => Promise<R>): Promise<R> {
    if (this.inTx) return fn(this);
    const result = await this.db
      .transaction()
      .execute((trx) => fn(new KyselyStore(trx, this.schema, this.dialect, this.hooks, true)));
    this.hooks.afterCommit?.();
    return result;
  }

  /** @internal */
  wrote(): void {
    if (!this.inTx) this.hooks.afterCommit?.();
  }
}

class KyselyTable<T extends Row> implements TableRepo<T> {
  private cols: Map<string, ColumnSpec>;
  constructor(
    private readonly s: KyselyStore,
    private readonly name: string,
  ) {
    this.cols = s.schema.columns(name);
  }

  private get db() {
    return this.s.db;
  }

  private ser(col: string, v: unknown): unknown {
    if (v === undefined) return null;
    const c = this.cols.get(col);
    if (!c || v === null) return v;
    switch (c.type) {
      case "json":
        return JSON.stringify(v);
      case "bool":
        return this.s.dialect === "postgres" ? !!v : v ? 1 : 0;
      case "int":
        return typeof v === "number" ? Math.trunc(v) : v === "" ? null : Number(v);
      case "real":
        return typeof v === "number" ? v : v === "" ? null : Number(v);
      default:
        return typeof v === "string" ? v : String(v);
    }
  }

  private de(row: Record<string, unknown>): T {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      const c = this.cols.get(k);
      if (!c || v === null || v === undefined) {
        out[k] = v ?? null;
        continue;
      }
      switch (c.type) {
        case "json":
          out[k] = typeof v === "string" ? safeJson(v) : v;
          break;
        case "bool":
          out[k] = v === true || v === 1 || v === "1" || v === "t";
          break;
        case "int":
        case "real":
          out[k] = typeof v === "number" ? v : Number(v);
          break;
        default:
          out[k] = v instanceof Date ? v.toISOString() : v;
      }
    }
    return out as T;
  }

  private serRow(row: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) if (this.cols.has(k)) out[k] = this.ser(k, v);
    return out;
  }

  private applyWhere<Q extends { where: (...a: any[]) => Q }>(q: Q, where: Where = {}): Q {
    for (const [k, cond] of Object.entries(where)) {
      if (!this.cols.has(k)) throw new Error(`Unknown column ${this.name}.${k}`);
      if (cond === null) q = q.where(k, "is", null);
      else if (typeof cond === "object" && !Array.isArray(cond)) {
        const c = cond as Record<string, unknown>;
        if ("in" in c) {
          const list = (c.in as unknown[]).map((v) => this.ser(k, v));
          q = list.length ? q.where(k, "in", list) : q.where(sql<boolean>`1 = 0`);
        } else if ("ne" in c)
          q = c.ne === null ? q.where(k, "is not", null) : q.where(k, "<>", this.ser(k, c.ne));
        else if ("like" in c) q = q.where(k, "like", c.like);
        else if ("lt" in c) q = q.where(k, "<", this.ser(k, c.lt));
        else if ("gt" in c) q = q.where(k, ">", this.ser(k, c.gt));
        else q = q.where(k, "=", this.ser(k, cond));
      } else q = q.where(k, "=", this.ser(k, cond));
    }
    return q;
  }

  async get(id: string): Promise<T | undefined> {
    const r = await this.db.selectFrom(this.name).selectAll().where("id", "=", id).executeTakeFirst();
    return r ? this.de(r) : undefined;
  }

  async find(where: Where): Promise<T | undefined> {
    const r = await this.applyWhere(this.db.selectFrom(this.name).selectAll(), where)
      .limit(1)
      .executeTakeFirst();
    return r ? this.de(r) : undefined;
  }

  async list(where: Where = {}, opts: ListOptions = {}): Promise<T[]> {
    let q = this.applyWhere(this.db.selectFrom(this.name).selectAll(), where);
    for (const o of opts.orderBy ?? []) {
      if (!this.cols.has(o.column)) throw new Error(`Unknown column ${this.name}.${o.column}`);
      q = q.orderBy(o.column, o.direction ?? "asc");
    }
    if (!opts.orderBy?.length && this.cols.has("id")) q = q.orderBy("id", "asc");
    if (opts.limit !== undefined) q = q.limit(opts.limit);
    if (opts.offset) {
      if (opts.limit === undefined) q = q.limit(1_000_000_000);
      q = q.offset(opts.offset);
    }
    return (await q.execute()).map((r) => this.de(r));
  }

  async count(where: Where = {}): Promise<number> {
    const r = await this.applyWhere(
      this.db.selectFrom(this.name).select((eb) => eb.fn.countAll().as("n")),
      where,
    ).executeTakeFirst();
    return Number((r as { n?: unknown } | undefined)?.n ?? 0);
  }

  async insert(row: T): Promise<T> {
    await this.db.insertInto(this.name).values(this.serRow(row)).execute();
    this.s.wrote();
    return row;
  }

  async insertMany(rows: T[]): Promise<void> {
    if (!rows.length) return;
    const width = Math.max(1, Object.keys(rows[0]!).length);
    const chunk = Math.max(1, Math.floor(900 / width));
    for (let i = 0; i < rows.length; i += chunk) {
      const part = rows.slice(i, i + chunk).map((r) => this.serRow(r));
      // normalise keys so every row has the same columns
      const keys = [...new Set(part.flatMap((r) => Object.keys(r)))];
      await this.db
        .insertInto(this.name)
        .values(part.map((r) => Object.fromEntries(keys.map((k) => [k, r[k] ?? null]))))
        .execute();
    }
    this.s.wrote();
  }

  async update(id: string, patch: Partial<T>): Promise<void> {
    const values = this.serRow(patch);
    delete values.id;
    if (!Object.keys(values).length) return;
    await this.db.updateTable(this.name).set(values).where("id", "=", id).execute();
    this.s.wrote();
  }

  async delete(id: string): Promise<void> {
    await this.db.deleteFrom(this.name).where("id", "=", id).execute();
    this.s.wrote();
  }

  async deleteWhere(where: Where): Promise<number> {
    const r = await this.applyWhere(this.db.deleteFrom(this.name), where).executeTakeFirst();
    this.s.wrote();
    return Number(r.numDeletedRows ?? 0);
  }
}

function safeJson(v: string): unknown {
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

export function columnSqlType(c: ColumnSpec, d: DialectName): RawBuilder<unknown> {
  const t = (() => {
    switch (c.type) {
      case "id":
        return "varchar(36)";
      case "text":
        return "varchar(255)";
      case "longtext":
        return d === "mysql" ? "mediumtext" : "text";
      case "int":
        return d === "mysql" ? "int" : "integer";
      case "real":
        return d === "postgres" ? "double precision" : d === "mysql" ? "double" : "real";
      case "bool":
        return d === "postgres" ? "boolean" : d === "mysql" ? "tinyint(1)" : "integer";
      case "json":
        return d === "postgres" ? "jsonb" : d === "mysql" ? "mediumtext" : "text";
      case "timestamp":
        return "varchar(32)";
    }
  })();
  return sql.raw(t);
}

export class KyselyMigrationRunner implements MigrationRunner {
  private ready = false;
  constructor(
    private readonly db: AnyDb,
    private readonly dialect: DialectName,
    private readonly hooks: StoreHooks = {},
  ) {}

  private async ensureLedger() {
    if (this.ready) return;
    await this.db.schema
      .createTable("module_migrations")
      .ifNotExists()
      .addColumn("id", sql.raw("varchar(64)"), (c) => c.primaryKey())
      .addColumn("module_id", sql.raw("varchar(64)"), (c) => c.notNull())
      .addColumn("name", sql.raw("varchar(128)"), (c) => c.notNull())
      .addColumn("applied_at", sql.raw("varchar(32)"), (c) => c.notNull())
      .execute();
    this.ready = true;
  }

  async applied(moduleId: string): Promise<string[]> {
    await this.ensureLedger();
    const rows = await this.db
      .selectFrom("module_migrations")
      .select("name")
      .where("module_id", "=", moduleId)
      .execute();
    return rows.map((r) => String(r.name));
  }

  async apply(moduleId: string, migrations: Migration[]): Promise<string[]> {
    const done = new Set(await this.applied(moduleId));
    const ran: string[] = [];
    for (const m of migrations) {
      if (done.has(m.name)) continue;
      for (const op of m.ops) await this.runOp(op);
      await this.db
        .insertInto("module_migrations")
        .values({
          id: `${moduleId}:${m.name}`.slice(0, 64),
          module_id: moduleId,
          name: m.name,
          applied_at: new Date().toISOString(),
        })
        .execute();
      ran.push(m.name);
    }
    if (ran.length) this.hooks.afterCommit?.();
    return ran;
  }

  async down(moduleId: string, migrations: Migration[]): Promise<void> {
    const applied = new Set(await this.applied(moduleId));
    for (const m of [...migrations].reverse()) {
      if (!applied.has(m.name)) continue;
      for (const op of [...m.ops].reverse()) {
        if (op.op === "createTable") await this.db.schema.dropTable(op.table.name).ifExists().execute();
        else if (op.op === "createIndex")
          await this.db.schema
            .dropIndex(op.name)
            .ifExists()
            .on(op.table)
            .execute()
            .catch(() => undefined);
        else if (op.op === "addColumn")
          await this.db.schema.alterTable(op.table).dropColumn(op.column.name).execute();
      }
      await this.db
        .deleteFrom("module_migrations")
        .where("module_id", "=", moduleId)
        .where("name", "=", m.name)
        .execute();
    }
  }

  private async runOp(op: Migration["ops"][number]) {
    const d = this.dialect;
    if (op.op === "createTable") {
      let b = this.db.schema.createTable(op.table.name).ifNotExists();
      for (const c of fullColumns(op.table)) {
        b = b.addColumn(c.name, columnSqlType(c, d), (col) => {
          let x = col;
          if (c.primaryKey) x = x.primaryKey();
          if (!c.nullable && !c.primaryKey) x = x.notNull();
          if (c.unique) x = x.unique();
          return x;
        });
      }
      await b.execute();
      for (const ix of op.table.indexes ?? [])
        await this.createIndex(op.table.name, ix.name, ix.columns, ix.unique);
    } else if (op.op === "addColumn") {
      await this.db.schema
        .alterTable(op.table)
        .addColumn(op.column.name, columnSqlType(op.column, d), (col) =>
          op.column.nullable === false ? col.notNull() : col,
        )
        .execute();
    } else if (op.op === "createIndex") {
      await this.createIndex(op.table, op.name, op.columns, op.unique);
    }
  }

  private async createIndex(table: string, name: string, columns: string[], unique?: boolean) {
    let b = this.db.schema.createIndex(name).on(table).columns(columns);
    if (unique) b = b.unique();
    if (d(this.dialect)) b = b.ifNotExists();
    try {
      await b.execute();
    } catch (e) {
      // MySQL has no IF NOT EXISTS for indexes; ignore duplicates
      if (!/Duplicate key name|already exists/i.test(String((e as Error).message))) throw e;
    }
  }
}

const d = (dialect: DialectName) => dialect !== "mysql";

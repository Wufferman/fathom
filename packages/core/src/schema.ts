/**
 * Dialect-neutral, declarative schema + migration description.
 * packages/db translates these into Kysely schema-builder calls, so the very same
 * migrations run on PostgreSQL, MySQL, SQLite and in-browser SQLite (WASM).
 */
export type ColumnType = "id" | "text" | "longtext" | "int" | "real" | "bool" | "json" | "timestamp";

export interface ColumnSpec {
  name: string;
  type: ColumnType;
  nullable?: boolean;
  primaryKey?: boolean;
  unique?: boolean;
}

export interface TableSpec {
  name: string;
  columns: ColumnSpec[];
  /** Adds id + created_at/by + updated_at/by. Default true. */
  standard?: boolean;
  indexes?: { name: string; columns: string[]; unique?: boolean }[];
}

export type MigrationOp =
  | { op: "createTable"; table: TableSpec }
  | { op: "addColumn"; table: string; column: ColumnSpec }
  | { op: "createIndex"; table: string; name: string; columns: string[]; unique?: boolean };

export interface Migration {
  name: string;
  ops: MigrationOp[];
}

export const STANDARD_COLUMNS: ColumnSpec[] = [
  { name: "created_at", type: "timestamp", nullable: true },
  { name: "created_by", type: "id", nullable: true },
  { name: "updated_at", type: "timestamp", nullable: true },
  { name: "updated_by", type: "id", nullable: true },
];

export function fullColumns(t: TableSpec): ColumnSpec[] {
  const cols = [...t.columns];
  if (t.standard !== false) {
    if (!cols.some((c) => c.name === "id")) cols.unshift({ name: "id", type: "id", primaryKey: true });
    for (const c of STANDARD_COLUMNS) if (!cols.some((x) => x.name === c.name)) cols.push(c);
  }
  return cols;
}

/** Column type information per table, derived from all migrations; used by stores to (de)serialise rows. */
export class SchemaRegistry {
  private tables = new Map<string, Map<string, ColumnSpec>>();

  addMigrations(migrations: Migration[]): void {
    for (const m of migrations)
      for (const op of m.ops) {
        if (op.op === "createTable") {
          const map = new Map<string, ColumnSpec>();
          for (const c of fullColumns(op.table)) map.set(c.name, c);
          this.tables.set(op.table.name, map);
        } else if (op.op === "addColumn") {
          this.tables.get(op.table)?.set(op.column.name, op.column);
        }
      }
  }

  columns(table: string): Map<string, ColumnSpec> {
    const t = this.tables.get(table);
    if (!t) throw new Error(`Unknown table ${table}`);
    return t;
  }

  has(table: string): boolean {
    return this.tables.has(table);
  }
}

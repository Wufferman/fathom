import type { Database as SqlJsDatabase, SqlValue } from "sql.js";

/**
 * Adapts a sql.js (SQLite compiled to WASM) database to the better-sqlite3-like
 * interface expected by Kysely's built-in SqliteDialect. This lets the browser demo
 * run exactly the same Kysely queries and migrations as the server.
 */
export class SqlJsKyselyDatabase {
  constructor(readonly raw: SqlJsDatabase) {}

  close(): void {
    this.raw.close();
  }

  prepare(sqlText: string) {
    const raw = this.raw;
    const norm = (params: ReadonlyArray<unknown>): SqlValue[] =>
      params.map((p) => {
        if (p === undefined || p === null) return null;
        if (typeof p === "boolean") return p ? 1 : 0;
        if (typeof p === "bigint") return Number(p);
        if (p instanceof Date) return p.toISOString();
        return p as SqlValue;
      });
    const isReader = /^\s*(select|with|pragma|explain)\b/i.test(sqlText) || /\breturning\b/i.test(sqlText);
    const all = (params: ReadonlyArray<unknown>): unknown[] => {
      const stmt = raw.prepare(sqlText);
      try {
        stmt.bind(norm(params));
        const rows: unknown[] = [];
        while (stmt.step()) rows.push(stmt.getAsObject());
        return rows;
      } finally {
        stmt.free();
      }
    };
    return {
      reader: isReader,
      all,
      run(params: ReadonlyArray<unknown>) {
        const stmt = raw.prepare(sqlText);
        try {
          stmt.run(norm(params));
        } finally {
          stmt.free();
        }
        const changes = raw.getRowsModified();
        const r = raw.exec("select last_insert_rowid() as id");
        const lastInsertRowid = Number(r[0]?.values[0]?.[0] ?? 0);
        return { changes, lastInsertRowid };
      },
      iterate(params: ReadonlyArray<unknown>): IterableIterator<unknown> {
        return all(params)[Symbol.iterator]() as IterableIterator<unknown>;
      },
    };
  }
}

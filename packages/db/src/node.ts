import { Kysely, MysqlDialect, PostgresDialect, SqliteDialect } from "kysely";
import type { DialectName } from "./store.js";

/**
 * Build a Kysely instance from DB_URL:
 *   sqlite:/data/fathom.db | sqlite::memory: | postgres://u:p@h:5432/db | mysql://u:p@h:3306/db
 */
export async function createNodeDb(url: string): Promise<{ db: Kysely<any>; dialect: DialectName }> {
  if (url.startsWith("sqlite:")) {
    const { default: Database } = await import("better-sqlite3");
    const file = url.slice("sqlite:".length) || ":memory:";
    const sqlite = new Database(file);
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    return { db: new Kysely({ dialect: new SqliteDialect({ database: sqlite }) }), dialect: "sqlite" };
  }
  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) {
    const pg = await import("pg");
    const Pool = pg.default?.Pool ?? pg.Pool;
    return {
      db: new Kysely({
        dialect: new PostgresDialect({ pool: new Pool({ connectionString: url, max: 10 }) }),
      }),
      dialect: "postgres",
    };
  }
  if (url.startsWith("mysql://")) {
    const mysql = await import("mysql2");
    const createPool = mysql.default?.createPool ?? mysql.createPool;
    return {
      db: new Kysely({
        dialect: new MysqlDialect({
          pool: createPool({
            uri: url,
            connectionLimit: 10,
            supportBigNumbers: true,
            bigNumberStrings: false,
          }),
        }),
      }),
      dialect: "mysql",
    };
  }
  throw new Error(`Unsupported DB_URL: ${url.replace(/:[^:@/]+@/, ":***@")}`);
}

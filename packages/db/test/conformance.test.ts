import { runConformanceSuite } from "@kestrel/testing";
import { openBrowserStorage } from "@kestrel/storage-browser";
import { KyselyMigrationRunner, KyselyStore } from "../src/index.js";
import { createNodeDb } from "../src/node.js";

for (const [name, url] of [
  ["sqlite (better-sqlite3)", "sqlite::memory:"],
  ["postgres", process.env.TEST_PG_URL],
  ["mysql", process.env.TEST_MYSQL_URL],
] as const) {
  runConformanceSuite({
    name,
    async setup(schema) {
      if (!url) return null;
      const { db, dialect } = await createNodeDb(url);
      return {
        store: new KyselyStore(db, schema, dialect),
        migrator: new KyselyMigrationRunner(db, dialect),
        teardown: () => db.destroy(),
      };
    },
  });
}

runConformanceSuite({
  name: "browser (sql.js WASM)",
  async setup(schema) {
    const s = await openBrowserStorage({ name: "conformance", schema, memoryOnly: true });
    return { store: s.store, migrator: s.migrator, teardown: async () => undefined };
  },
});

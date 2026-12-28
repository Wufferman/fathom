import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { SchemaRegistry, type Migration, type MigrationRunner, type Store } from "@fathom/core";

/**
 * Repository conformance suite. Every storage adapter (pg, mysql, sqlite, browser sqlite-wasm)
 * must pass exactly these tests.
 */
export const conformanceMigrations: Migration[] = [
  {
    name: "0001_conf",
    ops: [
      {
        op: "createTable",
        table: {
          name: "conf_item",
          columns: [
            { name: "title", type: "text" },
            { name: "body", type: "longtext", nullable: true },
            { name: "n", type: "int", nullable: true },
            { name: "score", type: "real", nullable: true },
            { name: "flag", type: "bool", nullable: true },
            { name: "meta", type: "json", nullable: true },
            { name: "due_at", type: "timestamp", nullable: true },
            { name: "owner_id", type: "id", nullable: true },
          ],
          indexes: [{ name: "conf_item_title", columns: ["title"] }],
        },
      },
    ],
  },
  {
    name: "0002_conf",
    ops: [{ op: "addColumn", table: "conf_item", column: { name: "extra", type: "text", nullable: true } }],
  },
];

export function conformanceSchema(): SchemaRegistry {
  const s = new SchemaRegistry();
  s.addMigrations(conformanceMigrations);
  return s;
}

export interface ConformanceTarget {
  name: string;
  /** Return null to skip (e.g. no TEST_PG_URL). Must create a fresh, empty database. */
  setup(
    schema: SchemaRegistry,
  ): Promise<{ store: Store; migrator: MigrationRunner; teardown(): Promise<void> } | null>;
}

const id = (n: number) => `0190f000-0000-7000-8000-${String(n).padStart(12, "0")}`;

export function runConformanceSuite(target: ConformanceTarget): void {
  describe(`repository conformance: ${target.name}`, () => {
    let env: Awaited<ReturnType<ConformanceTarget["setup"]>> = null;
    const schema = conformanceSchema();

    beforeAll(async () => {
      env = await target.setup(schema);
      if (env) {
        if (env.migrator.down) await env.migrator.down("conf", conformanceMigrations);
        await env.migrator.apply("conf", conformanceMigrations);
      }
    });
    afterAll(async () => {
      await env?.teardown();
    });
    const t = (name: string, fn: () => Promise<void>) =>
      it(name, async (ctx) => {
        if (!env) return ctx.skip();
        await fn();
      });

    t("migrations are idempotent and recorded", async () => {
      expect(await env!.migrator.apply("conf", conformanceMigrations)).toEqual([]);
      expect((await env!.migrator.applied("conf")).sort()).toEqual(["0001_conf", "0002_conf"]);
    });

    t("insert/get round-trips every column type", async () => {
      const repo = env!.store.table("conf_item");
      const row = {
        id: id(1),
        title: "Alpha",
        body: "x".repeat(5000),
        n: 42,
        score: 3.5,
        flag: true,
        meta: { a: [1, 2], b: { c: "d" } },
        due_at: "2026-01-02T03:04:05.000Z",
        owner_id: id(99),
        extra: "e",
      };
      await repo.insert(row);
      const got = await repo.get(id(1));
      expect(got).toMatchObject(row);
      expect(typeof got!.flag).toBe("boolean");
      expect(typeof got!.n).toBe("number");
    });

    t("nulls, false and zero survive", async () => {
      const repo = env!.store.table("conf_item");
      await repo.insert({
        id: id(2),
        title: "Beta",
        body: null,
        n: 0,
        score: 0,
        flag: false,
        meta: null,
        due_at: null,
        owner_id: null,
      });
      const got = await repo.get(id(2));
      expect(got).toMatchObject({ n: 0, score: 0, flag: false, meta: null, body: null });
    });

    t("list with where / in / ne / like / lt / order / limit / offset", async () => {
      const repo = env!.store.table("conf_item");
      await repo.insertMany([
        { id: id(3), title: "Gamma", n: 3, flag: true, due_at: "2025-01-01T00:00:00.000Z" },
        { id: id(4), title: "Delta", n: 4, flag: false, due_at: "2027-01-01T00:00:00.000Z" },
        { id: id(5), title: "Epsilon", n: 5, flag: true },
      ]);
      expect((await repo.list({ flag: true })).map((r) => r.title).sort()).toEqual([
        "Alpha",
        "Epsilon",
        "Gamma",
      ]);
      expect((await repo.list({ n: { in: [3, 5] } })).length).toBe(2);
      expect((await repo.list({ n: { in: [] } })).length).toBe(0);
      expect((await repo.list({ owner_id: null })).length).toBe(4);
      expect((await repo.list({ title: { ne: "Alpha" } })).length).toBe(4);
      expect((await repo.list({ title: { like: "%lta" } })).map((r) => r.title)).toEqual(["Delta"]);
      expect(
        (await repo.list({ due_at: { lt: "2026-06-01T00:00:00.000Z" } })).map((r) => r.title).sort(),
      ).toEqual(["Alpha", "Gamma"]);
      const ordered = await repo.list(
        {},
        { orderBy: [{ column: "n", direction: "desc" }], limit: 2, offset: 1 },
      );
      expect(ordered.map((r) => r.n)).toEqual([5, 4]);
      expect(await repo.count({ flag: false })).toBe(2);
      expect(await repo.count()).toBe(5);
      expect((await repo.find({ title: "Gamma" }))?.id).toBe(id(3));
    });

    t("update and delete", async () => {
      const repo = env!.store.table("conf_item");
      await repo.update(id(3), { title: "Gamma2", meta: { z: 1 }, flag: false });
      expect(await repo.get(id(3))).toMatchObject({ title: "Gamma2", meta: { z: 1 }, flag: false });
      await repo.delete(id(3));
      expect(await repo.get(id(3))).toBeUndefined();
      expect(await repo.deleteWhere({ title: { in: ["Delta", "Epsilon"] } })).toBe(2);
      expect(await repo.count()).toBe(2);
    });

    t("transactions commit and roll back", async () => {
      await env!.store.transaction(async (tx) => {
        await tx.table("conf_item").insert({ id: id(10), title: "InTx" });
        // nested transaction joins the outer one
        await tx.transaction(async (tx2) => tx2.table("conf_item").update(id(10), { n: 10 }));
      });
      expect((await env!.store.table("conf_item").get(id(10)))?.n).toBe(10);
      await expect(
        env!.store.transaction(async (tx) => {
          await tx.table("conf_item").insert({ id: id(11), title: "Rollback" });
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");
      expect(await env!.store.table("conf_item").get(id(11))).toBeUndefined();
    });

    t("bulk insert of many rows", async () => {
      const rows = Array.from({ length: 250 }, (_, i) => ({ id: id(1000 + i), title: `Bulk ${i}`, n: i }));
      await env!.store.table("conf_item").insertMany(rows);
      expect(await env!.store.table("conf_item").count({ title: { like: "Bulk %" } })).toBe(250);
    });
  });
}

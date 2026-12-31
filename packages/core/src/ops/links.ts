import { z } from "zod";
import { defineOp, type OpContext } from "../kernel.js";
import { can } from "../rbac.js";
import { AppError, newId } from "../util.js";

export interface LinkType {
  type: string;
  table: string;
  titleColumn: string;
  /** SPA route prefix; final href = `${href}/${id}` */
  href: string;
  label: string;
  module: string;
}

export const CORE_LINK_TYPES: LinkType[] = [
  {
    type: "requirement",
    table: "requirement_node",
    titleColumn: "short_title",
    href: "/requirements",
    label: "Requirement",
    module: "core",
  },
  {
    type: "document",
    table: "document",
    titleColumn: "title",
    href: "/documents",
    label: "Document",
    module: "core",
  },
  { type: "task", table: "task", titleColumn: "title", href: "/tasks", label: "Task", module: "core" },
];

export function linkTypes(ctx: OpContext): LinkType[] {
  const out = [...CORE_LINK_TYPES];
  for (const m of ctx.kernel.enabledModules())
    for (const t of m.linkTypes ?? [])
      out.push({
        ...t,
        label: t.type.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
        module: m.id,
      });
  return out;
}

export interface ResolvedLink {
  linkId: string;
  type: string;
  typeLabel: string;
  id: string;
  title: string;
  href: string;
  relation: string;
  direction: "out" | "in";
  extra?: Record<string, unknown>;
}

/** Titles of the records (people included) that these texts name by id. Other people's records only for who may read links. */
export async function namesIn(ctx: OpContext, texts: string[]): Promise<Record<string, string>> {
  const ids = [
    ...new Set(texts.flatMap((x) => x.match(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/g) ?? [])),
  ];
  const names: Record<string, string> = {};
  if (!ids.length) return names;
  for (const u of await listIn(ctx, "app_user", {}, "id", ids)) names[u.id] = String(u.display_name);
  if (can(ctx.actor, "requirements.read"))
    for (const t of linkTypes(ctx))
      for (const r of await listIn(ctx, t.table, {}, "id", ids)) names[r.id] = titleOf(t, r);
  return names;
}

const titleOf = (t: LinkType, r: Record<string, unknown>) =>
  t.type === "requirement"
    ? `${String(r.ref_id)} ${String(r[t.titleColumn])}`
    : String(r[t.titleColumn] ?? r.id);

export async function resolveLinks(ctx: OpContext, type: string, id: string): Promise<ResolvedLink[]> {
  return (await resolveLinksBatch(ctx, type, [id])).get(id) ?? [];
}

const CHUNK = 500;
async function listIn(
  ctx: OpContext,
  table: string,
  where: Record<string, unknown>,
  column: string,
  values: string[],
) {
  const out = [];
  for (let i = 0; i < values.length; i += CHUNK)
    out.push(
      ...(await ctx.store.table(table).list({ ...where, [column]: { in: values.slice(i, i + CHUNK) } })),
    );
  return out;
}

/**
 * Resolves the links of many records of one type with a fixed number of queries per linked type
 * (instead of several per record), so large Statements of Applicability stay fast on networked databases.
 */
export async function resolveLinksBatch(
  ctx: OpContext,
  type: string,
  ids: string[],
): Promise<Map<string, ResolvedLink[]>> {
  const unique = [...new Set(ids)];
  const result = new Map<string, ResolvedLink[]>(unique.map((id) => [id, []]));
  if (!unique.length) return result;
  const out = await listIn(ctx, "link", { from_type: type }, "from_id", unique);
  const inc = await listIn(ctx, "link", { to_type: type }, "to_id", unique);
  const types = new Map(linkTypes(ctx).map((t) => [t.type, t]));
  const entries = [
    ...out.map((l) => ({ l, dir: "out" as const })),
    ...inc.map((l) => ({ l, dir: "in" as const })),
  ].sort((a, b) => (a.dir === b.dir ? 0 : a.dir === "out" ? -1 : 1));
  const wanted = new Map<string, Set<string>>();
  for (const { l, dir } of entries) {
    const otherType = String(dir === "out" ? l.to_type : l.from_type);
    if (!types.has(otherType)) continue; // module disabled → hide, keep data
    let set = wanted.get(otherType);
    if (!set) wanted.set(otherType, (set = new Set()));
    set.add(String(dir === "out" ? l.to_id : l.from_id));
  }
  const rows = new Map<string, Map<string, Record<string, unknown>>>();
  for (const [t, set] of wanted)
    rows.set(t, new Map((await listIn(ctx, types.get(t)!.table, {}, "id", [...set])).map((r) => [r.id, r])));
  for (const { l, dir } of entries) {
    const selfId = String(dir === "out" ? l.from_id : l.to_id);
    const otherType = String(dir === "out" ? l.to_type : l.from_type);
    const otherId = String(dir === "out" ? l.to_id : l.from_id);
    const t = types.get(otherType);
    const row = rows.get(otherType)?.get(otherId);
    if (!t || !row) continue;
    result.get(selfId)?.push({
      linkId: l.id,
      type: otherType,
      typeLabel: t.label,
      id: otherId,
      title: titleOf(t, row),
      href: `${t.href}/${otherId}`,
      relation: String(l.relation),
      direction: dir,
      extra: otherType === "document" ? { kind: row.kind, external_ref_id: row.external_ref_id } : undefined,
    });
  }
  return result;
}

export const linkOps = [
  defineOp({
    name: "links.types",
    method: "GET",
    path: "/links/types",
    input: z.object({}),
    handler: async (ctx) => linkTypes(ctx),
  }),
  defineOp({
    name: "links.list",
    method: "GET",
    path: "/links",
    permission: "requirements.read",
    input: z.object({ type: z.string(), id: z.string() }),
    handler: (ctx, { type, id }) => resolveLinks(ctx, type, id),
  }),
  defineOp({
    name: "links.search",
    method: "GET",
    path: "/links/search",
    permission: "requirements.read",
    input: z.object({ type: z.string(), q: z.string().optional() }),
    async handler(ctx, { type, q }) {
      const t = linkTypes(ctx).find((x) => x.type === type);
      if (!t) throw new AppError("unknown_type", `Unknown link type ${type}`, 400);
      const rows = await ctx.store.table(t.table).list();
      const needle = (q ?? "").toLowerCase();
      return rows
        .map((r) => ({
          id: r.id,
          title: titleOf(t, r),
        }))
        .filter((r) => !needle || r.title.toLowerCase().includes(needle))
        .slice(0, 50);
    },
  }),
  defineOp({
    name: "links.create",
    method: "POST",
    path: "/links",
    permission: "requirements.write",
    input: z.object({
      fromType: z.string(),
      fromId: z.string(),
      toType: z.string(),
      toId: z.string(),
      relation: z.string().default("relates"),
    }),
    async handler(ctx, i) {
      const repo = ctx.store.table("link");
      const dup = await repo.find({
        from_type: i.fromType,
        from_id: i.fromId,
        to_type: i.toType,
        to_id: i.toId,
      });
      if (dup) return dup;
      const row = ctx.stamp(
        {
          id: newId(),
          from_type: i.fromType,
          from_id: i.fromId,
          to_type: i.toType,
          to_id: i.toId,
          relation: i.relation,
        },
        true,
      );
      await repo.insert(row);
      await ctx.audit("link.create", i.fromType, i.fromId, {
        to: `${i.toType}:${i.toId}`,
        relation: i.relation,
      });
      return row;
    },
  }),
  defineOp({
    name: "links.delete",
    method: "DELETE",
    path: "/links/:id",
    permission: "requirements.write",
    input: z.object({ id: z.string() }),
    async handler(ctx, { id }) {
      const repo = ctx.store.table("link");
      const l = await repo.get(id);
      if (!l) return { ok: true };
      await repo.delete(id);
      await ctx.audit("link.delete", String(l.from_type), String(l.from_id), {
        to: `${String(l.to_type)}:${String(l.to_id)}`,
      });
      return { ok: true };
    },
  }),
];

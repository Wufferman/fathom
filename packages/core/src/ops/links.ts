import { z } from "zod";
import { defineOp, type OpContext } from "../kernel.js";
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
  { type: "requirement", table: "requirement_node", titleColumn: "short_title", href: "/requirements", label: "Requirement", module: "core" },
  { type: "document", table: "document", titleColumn: "title", href: "/documents", label: "Document", module: "core" },
  { type: "task", table: "task", titleColumn: "title", href: "/tasks", label: "Task", module: "core" },
];

export function linkTypes(ctx: OpContext): LinkType[] {
  const out = [...CORE_LINK_TYPES];
  for (const m of ctx.kernel.enabledModules())
    for (const t of m.linkTypes ?? [])
      out.push({ ...t, label: t.type.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()), module: m.id });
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

export async function resolveLinks(ctx: OpContext, type: string, id: string): Promise<ResolvedLink[]> {
  const repo = ctx.store.table("link");
  const out = await repo.list({ from_type: type, from_id: id });
  const inc = await repo.list({ to_type: type, to_id: id });
  const types = new Map(linkTypes(ctx).map((t) => [t.type, t]));
  const result: ResolvedLink[] = [];
  for (const [l, dir] of [...out.map((l) => [l, "out"] as const), ...inc.map((l) => [l, "in"] as const)]) {
    const otherType = String(dir === "out" ? l.to_type : l.from_type);
    const otherId = String(dir === "out" ? l.to_id : l.from_id);
    const t = types.get(otherType);
    if (!t) continue; // module disabled → hide, keep data
    const row = await ctx.store.table(t.table).get(otherId);
    if (!row) continue;
    result.push({
      linkId: l.id,
      type: otherType,
      typeLabel: t.label,
      id: otherId,
      title: otherType === "requirement" ? `${String(row.ref_id)} ${String(row[t.titleColumn])}` : String(row[t.titleColumn] ?? otherId),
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
          title: type === "requirement" ? `${String(r.ref_id)} ${String(r[t.titleColumn])}` : String(r[t.titleColumn] ?? r.id),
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
      const dup = await repo.find({ from_type: i.fromType, from_id: i.fromId, to_type: i.toType, to_id: i.toId });
      if (dup) return dup;
      const row = ctx.stamp(
        { id: newId(), from_type: i.fromType, from_id: i.fromId, to_type: i.toType, to_id: i.toId, relation: i.relation },
        true,
      );
      await repo.insert(row);
      await ctx.audit("link.create", i.fromType, i.fromId, { to: `${i.toType}:${i.toId}`, relation: i.relation });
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
      await ctx.audit("link.delete", String(l.from_type), String(l.from_id), { to: `${String(l.to_type)}:${String(l.to_id)}` });
      return { ok: true };
    },
  }),
];

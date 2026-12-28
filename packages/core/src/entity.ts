import { z } from "zod";
import { diffObjects } from "./audit.js";
import { defineOp, type ModuleManifest, type NextAction, type OpContext, type OpDef } from "./kernel.js";
import type { ColumnType, Migration, TableSpec } from "./schema.js";
import type { Row } from "./store.js";
import { notFound } from "./util.js";

/**
 * Generic entity kit: a module declares its entities as field lists and gets
 * migrations, validated CRUD operations with audit logging, and (in the web app)
 * generated list/detail/form screens.
 */
export type FieldType = "text" | "longtext" | "number" | "date" | "enum" | "bool" | "user" | "ref" | "tags";

export interface FieldDef {
  name: string;
  type: FieldType;
  label: string;
  required?: boolean;
  options?: string[];
  /** For "ref": the target entity type (e.g. "asset"). */
  ref?: string;
  /** Shown in list views. */
  list?: boolean;
  /** Hidden below this experience level unless filled. */
  minExperience?: "simple" | "standard" | "expert";
  help?: string;
  default?: unknown;
  min?: number;
  max?: number;
  /**
   * Name of the migration that added this field to an existing module (e.g. "0002_cra"). Fields
   * without it are part of the module's first table; fields with it are added by `addColumn`, so
   * installations that already have the table get the column too.
   */
  addedIn?: string;
}

export interface EntityDef {
  type: string;
  table: string;
  label: string;
  labelPlural: string;
  titleField: string;
  /** Permission area, e.g. "risks" → risks.read / risks.write */
  area: string;
  fields: FieldDef[];
  /** Route in the SPA, e.g. "/risks" */
  route: string;
  /** Default sort column. */
  sort?: { column: string; direction?: "asc" | "desc" };
  /** Computed values written on create/update. */
  compute?(
    row: Record<string, unknown>,
    ctx: OpContext,
  ): Promise<Record<string, unknown>> | Record<string, unknown>;
  /** Extra validation; throw AppError to reject. */
  validate?(row: Record<string, unknown>, ctx: OpContext): Promise<void> | void;
  /** Extra columns computed but not user-editable. */
  computedColumns?: { name: string; type: ColumnType; label: string; list?: boolean; addedIn?: string }[];
}

const columnTypeFor = (f: FieldDef): ColumnType => {
  switch (f.type) {
    case "longtext":
      return "longtext";
    case "number":
      return "real";
    case "date":
      return "timestamp";
    case "bool":
      return "bool";
    case "tags":
      return "json";
    case "user":
    case "ref":
      return "id";
    default:
      return "text";
  }
};

const entityColumns = (def: EntityDef) => [
  ...def.fields.map((f) => ({ name: f.name, type: columnTypeFor(f), nullable: true, addedIn: f.addedIn })),
  ...(def.computedColumns ?? []).map((c) => ({
    name: c.name,
    type: c.type,
    nullable: true,
    addedIn: c.addedIn,
  })),
];

/** The entity's first table: every column not marked `addedIn`. */
export function entityTable(def: EntityDef): TableSpec {
  return {
    name: def.table,
    columns: entityColumns(def)
      .filter((c) => !c.addedIn)
      .map(({ addedIn: _a, ...c }) => c),
  };
}

export function entityMigration(name: string, defs: EntityDef[]): Migration {
  return { name, ops: defs.map((d) => ({ op: "createTable" as const, table: entityTable(d) })) };
}

/** `addColumn` migrations for fields marked `addedIn`, one per migration name, in name order. */
export function entityColumnMigrations(defs: EntityDef[]): Migration[] {
  const byName = new Map<string, Migration>();
  for (const d of defs)
    for (const { addedIn, ...column } of entityColumns(d)) {
      if (!addedIn) continue;
      const m = byName.get(addedIn) ?? { name: addedIn, ops: [] };
      m.ops.push({ op: "addColumn", table: d.table, column });
      byName.set(addedIn, m);
    }
  return [...byName.values()];
}

export function fieldSchema(f: FieldDef): z.ZodType {
  let s: z.ZodType;
  switch (f.type) {
    case "number": {
      let n = z.coerce.number();
      if (f.min !== undefined) n = n.min(f.min);
      if (f.max !== undefined) n = n.max(f.max);
      s = n;
      break;
    }
    case "bool":
      s = z.boolean();
      break;
    case "enum":
      s = z.enum((f.options ?? []) as [string, ...string[]]);
      break;
    case "tags":
      s = z.array(z.string());
      break;
    case "date":
      s = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Invalid date");
      break;
    default:
      s = f.required ? z.string().trim().min(1) : z.string();
  }
  return f.required ? s : s.nullable().optional();
}

export function entityInputSchema(def: EntityDef) {
  const shape: Record<string, z.ZodType> = {};
  for (const f of def.fields) shape[f.name] = fieldSchema(f);
  return z.object(shape);
}

export function entityOps(def: EntityDef): OpDef[] {
  const input = entityInputSchema(def);
  const read = `${def.area}.read`;
  const write = `${def.area}.write`;
  const repo = (ctx: OpContext) => ctx.store.table(def.table);
  const prepare = async (ctx: OpContext, data: Record<string, unknown>) => {
    const out = { ...data };
    for (const f of def.fields) if (out[f.name] === "") out[f.name] = null;
    if (def.compute) Object.assign(out, await def.compute(out, ctx));
    if (def.validate) await def.validate(out, ctx);
    return out;
  };
  return [
    defineOp({
      name: `${def.type}.list`,
      method: "GET",
      path: `/${def.area}/${def.type}`,
      permission: read,
      input: z.object({ q: z.string().optional() }),
      async handler(ctx, { q }) {
        const rows = await repo(ctx).list(
          {},
          { orderBy: [def.sort ?? { column: def.titleField, direction: "asc" }] },
        );
        if (!q) return rows;
        const needle = q.toLowerCase();
        return rows.filter((r) =>
          String(r[def.titleField] ?? "")
            .toLowerCase()
            .includes(needle),
        );
      },
    }),
    defineOp({
      name: `${def.type}.get`,
      method: "GET",
      path: `/${def.area}/${def.type}/:id`,
      permission: read,
      input: z.object({ id: z.string() }),
      async handler(ctx, { id }) {
        const row = await repo(ctx).get(id);
        if (!row) throw notFound(def.label);
        return row;
      },
    }),
    defineOp({
      name: `${def.type}.create`,
      method: "POST",
      path: `/${def.area}/${def.type}`,
      permission: write,
      input,
      async handler(ctx, data) {
        const row = ctx.stamp((await prepare(ctx, data as Record<string, unknown>)) as Row, true);
        await repo(ctx).insert(row);
        await ctx.audit(`${def.type}.create`, def.type, row.id, diffObjects(undefined, row));
        return row;
      },
    }),
    defineOp({
      name: `${def.type}.update`,
      method: "PUT",
      path: `/${def.area}/${def.type}/:id`,
      permission: write,
      input: input.partial().extend({ id: z.string() }),
      async handler(ctx, { id: rawId, ...patch }) {
        const id = String(rawId);
        const before = await repo(ctx).get(id);
        if (!before) throw notFound(def.label);
        const merged = await prepare(ctx, { ...before, ...patch });
        const changed: Record<string, unknown> = {};
        for (const k of [...Object.keys(patch), ...(def.computedColumns ?? []).map((c) => c.name)])
          if (k in merged) changed[k] = merged[k];
        await repo(ctx).update(id, ctx.stamp(changed));
        await ctx.audit(`${def.type}.update`, def.type, id, diffObjects(before, { ...before, ...changed }));
        return { ...before, ...changed };
      },
    }),
    defineOp({
      name: `${def.type}.delete`,
      method: "DELETE",
      path: `/${def.area}/${def.type}/:id`,
      permission: write,
      input: z.object({ id: z.string() }),
      async handler(ctx, { id }) {
        const before = await repo(ctx).get(id);
        if (!before) throw notFound(def.label);
        await repo(ctx).delete(id);
        await ctx.store.table("link").deleteWhere({ from_type: def.type, from_id: id });
        await ctx.store.table("link").deleteWhere({ to_type: def.type, to_id: id });
        await ctx.audit(`${def.type}.delete`, def.type, id, { deleted: before[def.titleField] ?? id });
        return { ok: true };
      },
    }),
  ];
}

export interface EntityModuleOptions extends Omit<
  ModuleManifest,
  "migrations" | "permissions" | "linkTypes"
> {
  area: string;
  entities: EntityDef[];
  extraMigrations?: Migration[];
  extraPermissions?: { id: string; description: string }[];
}

/** Build a ModuleManifest from entity definitions. */
export function defineEntityModule(o: EntityModuleOptions): ModuleManifest & { entities: EntityDef[] } {
  const { area, entities, extraMigrations, extraPermissions, ...rest } = o;
  return {
    ...rest,
    entities,
    migrations: [
      entityMigration(`0001_${o.id.replace(/-/g, "_")}`, entities),
      ...[...entityColumnMigrations(entities), ...(extraMigrations ?? [])].sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    ],
    permissions: [
      { id: `${area}.read`, description: `View ${o.displayName}` },
      { id: `${area}.write`, description: `Edit ${o.displayName}` },
      ...(extraPermissions ?? []),
    ],
    ops: [...entities.flatMap(entityOps), ...(o.ops ?? [])],
    linkTypes: entities.map((e) => ({
      type: e.type,
      table: e.table,
      titleColumn: e.titleField,
      href: e.route,
    })),
  };
}

/** Helper for modules: next actions for overdue date fields. */
export async function overdueActions(
  ctx: OpContext,
  def: EntityDef,
  dateField: string,
  module: string,
  opts: { openWhere?: (r: Row) => boolean; priority?: number; label: string },
): Promise<NextAction[]> {
  const now = Date.now();
  const rows = await ctx.store.table(def.table).list();
  return rows
    .filter((r) => r[dateField] && Date.parse(String(r[dateField])) < now && (opts.openWhere?.(r) ?? true))
    .map((r) => ({
      id: `${def.type}:${r.id}:${dateField}`,
      title: `${opts.label}: ${String(r[def.titleField] ?? "")}`,
      detail: `Due ${String(r[dateField]).slice(0, 10)}`,
      priority: opts.priority ?? 60,
      href: `${def.route}/${r.id}`,
      module,
    }));
}

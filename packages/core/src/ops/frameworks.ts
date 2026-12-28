import { z } from "zod";
import { diffObjects } from "../audit.js";
import { effectiveDepth, type Depth, type DepthRule, type DepthSource } from "../depth.js";
import { defineOp, type OpContext } from "../kernel.js";
import {
  flattenPack,
  frameworkPackSchema,
  mappingPackSchema,
  nodeUrn,
  type FrameworkPack,
  type MappingPack,
} from "../packs.js";
import type { Row } from "../store.js";
import { addMonths, AppError, newId, notFound } from "../util.js";

export interface FrameworkRow extends Row {
  urn: string;
  ref_id: string;
  name: string;
  version: string;
  provider: string | null;
  copyright: string | null;
  license: string | null;
  description: string | null;
  pack_version: string;
  enabled: boolean;
}

export interface NodeRow extends Row {
  framework_id: string;
  parent_id: string | null;
  urn: string;
  ref_id: string;
  short_title: string;
  kind: "clause" | "control" | "section" | "info";
  assessable: boolean;
  sort: number;
  tags: string[] | null;
  guidance: string | null;
  user_text: string | null;
}

export interface StateRow extends Row {
  applicable: boolean;
  exclusion_reason: string | null;
  inclusion_reason: string | null;
  depth: number | null;
  status: string;
  owner_id: string | null;
  implementation_note: string | null;
  next_review_at: string | null;
  review_cycle_months: number | null;
  maturity: number | null;
  approved_by: string | null;
  approved_at: string | null;
}

export type ReqStatus = "not_started" | "in_progress" | "implemented";

export interface RequirementView {
  id: string;
  frameworkId: string;
  parentId: string | null;
  urn: string;
  refId: string;
  title: string;
  kind: NodeRow["kind"];
  assessable: boolean;
  tags: string[];
  sort: number;
  depth: Depth;
  depthSource: DepthSource;
  explicitDepth: number | null;
  applicable: boolean;
  status: ReqStatus | "not_applicable";
  ownerId: string | null;
  nextReviewAt: string | null;
  hasUserText: boolean;
  linkCount: number;
  /** Rolled-up progress for sections: implemented / applicable assessable descendants. */
  progress?: { implemented: number; total: number };
}

const emptyState = (id: string): StateRow => ({
  id,
  applicable: true,
  exclusion_reason: null,
  inclusion_reason: null,
  depth: null,
  status: "not_started",
  owner_id: null,
  implementation_note: null,
  next_review_at: null,
  review_cycle_months: null,
  maturity: null,
  approved_by: null,
  approved_at: null,
});

export async function loadRequirements(ctx: OpContext, frameworkId?: string): Promise<RequirementView[]> {
  const nodes = await ctx.store
    .table<NodeRow>("requirement_node")
    .list(frameworkId ? { framework_id: frameworkId } : {}, { orderBy: [{ column: "sort" }] });
  const enabledFw = new Set(
    (await ctx.store.table<FrameworkRow>("framework").list({ enabled: true })).map((f) => f.id),
  );
  const filtered = frameworkId ? nodes : nodes.filter((n) => enabledFw.has(n.framework_id));
  const states = new Map((await ctx.store.table<StateRow>("requirement_state").list()).map((s) => [s.id, s]));
  const rules = await ctx.store.table<DepthRule & Row>("depth_rule").list();
  const links = await ctx.store.table("link").list({ from_type: "requirement" });
  const linkCounts = new Map<string, number>();
  for (const l of links) linkCounts.set(String(l.from_id), (linkCounts.get(String(l.from_id)) ?? 0) + 1);
  const parent = new Map(filtered.map((n) => [n.id, n.parent_id]));
  const ancestors = (id: string) => {
    const out: string[] = [];
    let p = parent.get(id);
    while (p) {
      out.push(p);
      p = parent.get(p);
    }
    return out;
  };
  const views: RequirementView[] = filtered.map((n) => {
    const s = states.get(n.id);
    const tags = n.tags ?? [];
    const eff = effectiveDepth(
      { id: n.id, framework_id: n.framework_id, kind: n.kind, tags, ancestors: ancestors(n.id) },
      rules,
      s?.depth,
    );
    const applicable = eff.depth > 0;
    return {
      id: n.id,
      frameworkId: n.framework_id,
      parentId: n.parent_id,
      urn: n.urn,
      refId: n.ref_id,
      title: n.short_title,
      kind: n.kind,
      assessable: n.assessable,
      tags,
      sort: n.sort,
      depth: eff.depth,
      depthSource: eff.source,
      explicitDepth: s?.depth ?? null,
      applicable,
      status: applicable ? ((s?.status as ReqStatus) ?? "not_started") : "not_applicable",
      ownerId: s?.owner_id ?? null,
      nextReviewAt: s?.next_review_at ?? null,
      hasUserText: !!n.user_text,
      linkCount: linkCounts.get(n.id) ?? 0,
    };
  });
  // roll-up progress
  const byId = new Map(views.map((v) => [v.id, v]));
  for (const v of views) {
    if (!v.assessable || !v.applicable) continue;
    for (const a of ancestors(v.id)) {
      const av = byId.get(a);
      if (!av) continue;
      av.progress ??= { implemented: 0, total: 0 };
      av.progress.total++;
      if (v.status === "implemented") av.progress.implemented++;
    }
  }
  return views;
}

export async function importFrameworkPack(ctx: OpContext, pack: FrameworkPack): Promise<FrameworkRow> {
  const fwRepo = ctx.store.table<FrameworkRow>("framework");
  const nodeRepo = ctx.store.table<NodeRow>("requirement_node");
  let fw = await fwRepo.find({ urn: pack.urn });
  const fields = {
    urn: pack.urn,
    ref_id: pack.refId,
    name: pack.name,
    version: pack.version,
    provider: pack.provider ?? null,
    copyright: pack.copyright,
    license: pack.license,
    description: pack.description ?? null,
    pack_version: pack.packVersion,
  };
  if (fw) {
    await fwRepo.update(fw.id, ctx.stamp(fields));
    fw = { ...fw, ...fields };
  } else {
    fw = ctx.stamp({ ...fields, id: newId(), enabled: true } as FrameworkRow, true);
    await fwRepo.insert(fw);
  }
  // upsert nodes by urn (keeps ids, states, user_text and links stable across pack upgrades / amendments)
  const existing = new Map((await nodeRepo.list({ framework_id: fw.id })).map((n) => [n.urn, n]));
  const idByRef = new Map<string, string>();
  const flat = flattenPack(pack);
  for (const n of flat) idByRef.set(n.refId, existing.get(nodeUrn(pack.urn, n.refId))?.id ?? newId());
  const fresh: NodeRow[] = [];
  for (const n of flat) {
    const urn = nodeUrn(pack.urn, n.refId);
    const row = {
      framework_id: fw.id,
      parent_id: n.parentRef ? (idByRef.get(n.parentRef) ?? null) : null,
      urn,
      ref_id: n.refId,
      short_title: n.title,
      kind: n.kind,
      assessable: n.assessable ?? (n.kind === "clause" || n.kind === "control"),
      sort: n.sort,
      tags: n.tags ?? [],
      guidance: n.guidance ?? null,
    };
    const ex = existing.get(urn);
    if (ex) await nodeRepo.update(ex.id, row);
    else fresh.push(ctx.stamp({ ...row, id: idByRef.get(n.refId)!, user_text: null } as NodeRow, true));
  }
  if (fresh.length) await nodeRepo.insertMany(fresh);
  // checklist
  const cl = ctx.store.table("checklist_item");
  await cl.deleteWhere({ framework_id: fw.id });
  if (pack.checklist?.length)
    await cl.insertMany(
      pack.checklist.map((c, i) =>
        ctx.stamp(
          {
            id: newId(),
            framework_id: fw!.id,
            key: c.key,
            clause: c.clause,
            title: c.title,
            suggested_doc_type: c.suggestedDocType ?? null,
            sort: i,
          },
          true,
        ),
      ),
    );
  await ctx.audit("framework.import", "framework", fw.id, {
    urn: pack.urn,
    packVersion: pack.packVersion,
    nodes: flat.length,
  });
  return fw;
}

export async function importMappingPack(ctx: OpContext, pack: MappingPack): Promise<number> {
  const repo = ctx.store.table("mapping");
  await repo.deleteWhere({ pack: pack.urn });
  await repo.insertMany(
    pack.entries.map((e) =>
      ctx.stamp(
        {
          id: newId(),
          source_urn: nodeUrn(pack.source, e.source),
          target_urn: nodeUrn(pack.target, e.target),
          relationship: e.relationship,
          note: e.note ?? null,
          pack: pack.urn,
        },
        true,
      ),
    ),
  );
  await ctx.audit("mapping.import", "mapping_pack", pack.urn, { entries: pack.entries.length });
  return pack.entries.length;
}

const depthInput = z.number().int().min(0).max(3);

export const frameworkOps = [
  defineOp({
    name: "frameworks.list",
    method: "GET",
    path: "/frameworks",
    permission: "requirements.read",
    input: z.object({}),
    async handler(ctx) {
      // import order (uuidv7 ids are time-ordered): the primary framework chosen first stays first
      const fws = await ctx.store.table<FrameworkRow>("framework").list({}, { orderBy: [{ column: "id" }] });
      const reqs = await loadRequirements(ctx);
      const all = new Map<string, RequirementView[]>();
      for (const r of reqs) {
        const list = all.get(r.frameworkId);
        if (list) list.push(r);
        else all.set(r.frameworkId, [r]);
      }
      return fws.map((f) => {
        const rs = (all.get(f.id) ?? []).filter((r) => r.assessable && r.applicable);
        return { ...f, total: rs.length, implemented: rs.filter((r) => r.status === "implemented").length };
      });
    },
  }),
  defineOp({
    name: "frameworks.import",
    method: "POST",
    path: "/frameworks/import",
    permission: "admin.frameworks",
    input: z.object({ pack: z.unknown() }),
    async handler(ctx, { pack }) {
      const t = (pack as { type?: string })?.type;
      if (t === "mapping") return { mappings: await importMappingPack(ctx, mappingPackSchema.parse(pack)) };
      return { framework: await importFrameworkPack(ctx, frameworkPackSchema.parse(pack)) };
    },
  }),
  defineOp({
    name: "frameworks.setEnabled",
    method: "PUT",
    path: "/frameworks/:id/enabled",
    permission: "admin.frameworks",
    input: z.object({ id: z.string(), enabled: z.boolean() }),
    async handler(ctx, { id, enabled }) {
      await ctx.store.table("framework").update(id, ctx.stamp({ enabled }));
      await ctx.audit(enabled ? "framework.enable" : "framework.disable", "framework", id);
      return { ok: true };
    },
  }),
  defineOp({
    name: "requirements.list",
    method: "GET",
    path: "/requirements",
    permission: "requirements.read",
    input: z.object({ frameworkId: z.string().optional() }),
    handler: (ctx, { frameworkId }) => loadRequirements(ctx, frameworkId),
  }),
  defineOp({
    name: "requirements.get",
    method: "GET",
    path: "/requirements/:id",
    permission: "requirements.read",
    input: z.object({ id: z.string() }),
    async handler(ctx, { id }) {
      const node = await ctx.store.table<NodeRow>("requirement_node").get(id);
      if (!node) throw notFound("Requirement");
      const views = await loadRequirements(ctx, node.framework_id);
      const byId = new Map(views.map((v) => [v.id, v]));
      const view = byId.get(id)!;
      const state = (await ctx.store.table<StateRow>("requirement_state").get(id)) ?? emptyState(id);
      const framework = await ctx.store.table<FrameworkRow>("framework").get(node.framework_id);
      const pathIds: string[] = [];
      let p = node.parent_id;
      while (p) {
        pathIds.unshift(p);
        p = byId.get(p)?.parentId ?? null;
      }
      const mappings = await ctx.store.table("mapping").list({ source_urn: node.urn });
      const mappedFrom = await ctx.store.table("mapping").list({ target_urn: node.urn });
      const mappedUrns = [
        ...mappings.map((m) => String(m.target_urn)),
        ...mappedFrom.map((m) => String(m.source_urn)),
      ];
      const mapped = mappedUrns.length
        ? (await ctx.store.table<NodeRow>("requirement_node").list({ urn: { in: mappedUrns } })).map((n) => ({
            id: n.id,
            refId: n.ref_id,
            title: n.short_title,
            frameworkId: n.framework_id,
            relationship: String(
              (mappings.find((m) => m.target_urn === n.urn) ?? mappedFrom.find((m) => m.source_urn === n.urn))
                ?.relationship ?? "related",
            ),
          }))
        : [];
      return {
        ...view,
        guidance: node.guidance,
        userText: node.user_text,
        state,
        framework,
        path: pathIds.map((pid) => byId.get(pid)).filter(Boolean),
        children: views.filter((v) => v.parentId === id),
        mapped,
      };
    },
  }),
  defineOp({
    name: "requirements.updateState",
    method: "PUT",
    path: "/requirements/:id/state",
    permission: "requirements.write",
    input: z.object({
      id: z.string(),
      depth: depthInput.nullable().optional(),
      status: z.enum(["not_started", "in_progress", "implemented"]).optional(),
      ownerId: z.string().nullable().optional(),
      implementationNote: z.string().nullable().optional(),
      exclusionReason: z.string().nullable().optional(),
      inclusionReason: z.string().nullable().optional(),
      reviewCycleMonths: z.number().int().min(1).max(60).nullable().optional(),
      nextReviewAt: z.string().nullable().optional(),
      maturity: z.number().int().min(0).max(5).nullable().optional(),
      confirmDepthReduction: z.boolean().optional(),
    }),
    async handler(ctx, input) {
      const node = await ctx.store.table<NodeRow>("requirement_node").get(input.id);
      if (!node) throw notFound("Requirement");
      const repo = ctx.store.table<StateRow>("requirement_state");
      const existing = await repo.get(input.id);
      const before = existing ?? emptyState(input.id);
      const next: StateRow = { ...before };
      if (input.depth !== undefined) next.depth = input.depth;
      if (input.status !== undefined) next.status = input.status;
      if (input.ownerId !== undefined) next.owner_id = input.ownerId;
      if (input.implementationNote !== undefined) next.implementation_note = input.implementationNote;
      if (input.exclusionReason !== undefined) next.exclusion_reason = input.exclusionReason;
      if (input.inclusionReason !== undefined) next.inclusion_reason = input.inclusionReason;
      if (input.maturity !== undefined) next.maturity = input.maturity;
      if (input.reviewCycleMonths !== undefined) next.review_cycle_months = input.reviewCycleMonths;
      if (input.nextReviewAt !== undefined) next.next_review_at = input.nextReviewAt;
      if (input.status === "implemented" && next.review_cycle_months && !input.nextReviewAt)
        next.next_review_at = addMonths(new Date().toISOString(), next.review_cycle_months);

      if (next.depth === 0) {
        if (node.kind === "clause")
          throw new AppError("clause_mandatory", "Clauses 4–10 are mandatory and cannot be excluded", 400);
        if (!next.exclusion_reason?.trim())
          throw new AppError(
            "justification_required",
            "Excluding a requirement requires a justification",
            400,
          );
      }
      if (input.depth !== undefined && !input.confirmDepthReduction) {
        const views = await loadRequirements(ctx, node.framework_id);
        const byId = new Map(views.map((v) => [v.id, v]));
        const cur = byId.get(node.id)!;
        const rules = await ctx.store.table<DepthRule & Row>("depth_rule").list();
        const anc: string[] = [];
        let p = node.parent_id;
        while (p) {
          anc.push(p);
          p = byId.get(p)?.parentId ?? null;
        }
        const newEff = effectiveDepth(
          {
            id: node.id,
            framework_id: node.framework_id,
            kind: node.kind,
            tags: node.tags ?? [],
            ancestors: anc,
          },
          rules,
          next.depth,
        );
        if (newEff.depth < cur.depth && cur.linkCount > 0)
          throw new AppError(
            "confirm_required",
            "This requirement has linked evidence; confirm the depth reduction",
            409,
            {
              from: cur.depth,
              to: newEff.depth,
              links: cur.linkCount,
            },
          );
      }
      next.applicable = next.depth !== 0;
      const stamped = ctx.stamp(next, !existing);
      if (existing) await repo.update(input.id, stamped);
      else await repo.insert(stamped);
      await ctx.audit("requirement.update", "requirement", input.id, diffObjects(before, next));
      return stamped;
    },
  }),
  defineOp({
    name: "requirements.approve",
    method: "POST",
    path: "/requirements/:id/approve",
    permission: "requirements.approve",
    input: z.object({ id: z.string() }),
    async handler(ctx, { id }) {
      const repo = ctx.store.table<StateRow>("requirement_state");
      const s = await repo.get(id);
      if (!s) throw new AppError("no_state", "Nothing to approve yet", 400);
      const patch = { approved_by: ctx.actor!.userId, approved_at: new Date().toISOString() };
      await repo.update(id, ctx.stamp(patch));
      await ctx.audit("requirement.approve", "requirement", id);
      return { ...s, ...patch };
    },
  }),
  defineOp({
    name: "requirements.setUserText",
    method: "PUT",
    path: "/requirements/:id/user-text",
    permission: "requirements.write",
    input: z.object({ id: z.string(), text: z.string().nullable() }),
    async handler(ctx, { id, text }) {
      await ctx.store.table("requirement_node").update(id, ctx.stamp({ user_text: text }));
      await ctx.audit("requirement.user_text", "requirement", id);
      return { ok: true };
    },
  }),
  defineOp({
    name: "requirements.importUserText",
    method: "POST",
    path: "/frameworks/:frameworkId/user-text",
    permission: "admin.frameworks",
    input: z.object({
      frameworkId: z.string(),
      rows: z.array(z.object({ refId: z.string(), text: z.string() })),
    }),
    async handler(ctx, { frameworkId, rows }) {
      const repo = ctx.store.table<NodeRow>("requirement_node");
      const nodes = new Map((await repo.list({ framework_id: frameworkId })).map((n) => [n.ref_id, n]));
      let updated = 0;
      const unknown: string[] = [];
      for (const r of rows) {
        const n = nodes.get(r.refId.trim());
        if (!n) {
          unknown.push(r.refId);
          continue;
        }
        await repo.update(n.id, { user_text: r.text });
        updated++;
      }
      await ctx.audit("requirement.user_text_import", "framework", frameworkId, { updated });
      return { updated, unknown };
    },
  }),
  defineOp({
    name: "depthRules.list",
    method: "GET",
    path: "/depth-rules",
    permission: "requirements.read",
    input: z.object({}),
    handler: (ctx) =>
      ctx.store.table("depth_rule").list({}, { orderBy: [{ column: "priority", direction: "desc" }] }),
  }),
  defineOp({
    name: "depthRules.delete",
    method: "DELETE",
    path: "/depth-rules/:id",
    permission: "requirements.approve",
    input: z.object({ id: z.string() }),
    async handler(ctx, { id }) {
      await ctx.store.table("depth_rule").delete(id);
      await ctx.audit("depth_rule.delete", "depth_rule", id);
      return { ok: true };
    },
  }),
  defineOp({
    name: "depth.bulkPreview",
    method: "POST",
    path: "/depth/bulk-preview",
    permission: "requirements.read",
    mutates: false,
    input: bulkSchema(),
    async handler(ctx, input) {
      return bulkPlan(ctx, input);
    },
  }),
  defineOp({
    name: "depth.bulkApply",
    method: "POST",
    path: "/depth/bulk-apply",
    permission: "requirements.approve",
    input: bulkSchema(),
    async handler(ctx, input) {
      const plan = await bulkPlan(ctx, input);
      const stateRepo = ctx.store.table<StateRow>("requirement_state");
      if (input.depth === 0) {
        if (!input.justification?.trim())
          throw new AppError(
            "justification_required",
            "Excluding requirements requires a justification",
            400,
          );
        for (const c of plan.changes) {
          if (c.kind === "clause") continue;
          const ex = await stateRepo.get(c.id);
          const row = ctx.stamp(
            {
              ...(ex ?? emptyState(c.id)),
              depth: 0,
              applicable: false,
              exclusion_reason: input.justification,
            },
            !ex,
          );
          if (ex) await stateRepo.update(c.id, row);
          else await stateRepo.insert(row);
        }
      } else {
        const scope = input.tag ? "tag" : input.nodeId ? "node" : input.frameworkId ? "framework" : "global";
        const target = input.tag ?? input.nodeId ?? input.frameworkId ?? null;
        const rules = ctx.store.table("depth_rule");
        await rules.deleteWhere({ scope, target });
        await rules.insert(
          ctx.stamp({ id: newId(), scope, target, depth: input.depth, priority: input.priority ?? 0 }, true),
        );
        if (input.overrideExplicit)
          for (const c of plan.matched) {
            const ex = await stateRepo.get(c);
            if (ex && ex.depth !== null)
              await stateRepo.update(c, ctx.stamp({ depth: null, applicable: true }));
          }
      }
      await ctx.audit("depth.bulk_apply", "depth_rule", null, { ...input, affected: plan.changes.length });
      return plan;
    },
  }),
  defineOp({
    name: "soa.get",
    method: "GET",
    path: "/soa/:frameworkId",
    permission: "requirements.read",
    input: z.object({ frameworkId: z.string() }),
    handler: (ctx, { frameworkId }) => generateSoA(ctx, frameworkId),
  }),
  defineOp({
    name: "checklist.get",
    method: "GET",
    path: "/checklist",
    permission: "requirements.read",
    input: z.object({ frameworkId: z.string().optional() }),
    async handler(ctx, { frameworkId }) {
      const items = await ctx.store
        .table("checklist_item")
        .list(frameworkId ? { framework_id: frameworkId } : {}, { orderBy: [{ column: "sort" }] });
      const { resolveLinksBatch } = await import("./links.js");
      const links = await resolveLinksBatch(
        ctx,
        "checklist",
        items.map((i) => String(i.key)),
      );
      return items.map((i) => {
        const l = links.get(String(i.key)) ?? [];
        return { ...i, links: l, satisfied: l.length > 0 };
      });
    },
  }),
];

function bulkSchema() {
  return z.object({
    frameworkId: z.string().optional(),
    nodeId: z.string().optional(),
    tag: z.string().optional(),
    depth: depthInput,
    priority: z.number().int().optional(),
    justification: z.string().optional(),
    overrideExplicit: z.boolean().optional(),
  });
}

async function bulkPlan(
  ctx: OpContext,
  input: { frameworkId?: string; nodeId?: string; tag?: string; depth: number; overrideExplicit?: boolean },
) {
  const views = await loadRequirements(ctx, input.frameworkId);
  const byId = new Map(views.map((v) => [v.id, v]));
  const isUnder = (v: RequirementView, root: string) => {
    let p: string | null = v.id;
    while (p) {
      if (p === root) return true;
      p = byId.get(p)?.parentId ?? null;
    }
    return false;
  };
  const matched = views.filter(
    (v) =>
      v.assessable &&
      (!input.nodeId || isUnder(v, input.nodeId)) &&
      (!input.tag || v.tags.includes(input.tag)),
  );
  const changes = matched
    .map((v) => {
      const floor = v.kind === "clause" ? 1 : 0;
      const target = Math.max(floor, input.depth);
      const blockedByExplicit = input.depth > 0 && v.explicitDepth !== null && !input.overrideExplicit;
      return {
        id: v.id,
        refId: v.refId,
        title: v.title,
        kind: v.kind,
        from: v.depth,
        to: blockedByExplicit ? v.depth : target,
        blockedByExplicit,
        hasLinks: v.linkCount > 0,
      };
    })
    .filter((c) => c.from !== c.to || c.blockedByExplicit);
  return {
    matched: matched.map((m) => m.id),
    changes: changes.filter((c) => !c.blockedByExplicit),
    keptExplicit: changes.filter((c) => c.blockedByExplicit).length,
    clausesProtected: input.depth === 0 ? matched.filter((m) => m.kind === "clause").length : 0,
    reductionsWithEvidence: changes.filter((c) => !c.blockedByExplicit && c.to < c.from && c.hasLinks).length,
  };
}

export interface SoARow {
  id: string;
  refId: string;
  title: string;
  theme: string;
  applicable: boolean;
  justification: string;
  status: string;
  depth: number;
  owner: string;
  implementation: string;
  linked: string[];
  tags: string[];
  approved: boolean;
}

export async function generateSoA(ctx: OpContext, frameworkId: string) {
  const fw = await ctx.store.table<FrameworkRow>("framework").get(frameworkId);
  if (!fw) throw notFound("Framework");
  const views = await loadRequirements(ctx, frameworkId);
  const states = new Map((await ctx.store.table<StateRow>("requirement_state").list()).map((s) => [s.id, s]));
  const users = new Map(
    (await ctx.store.table("app_user").list()).map((u) => [u.id, String(u.display_name)]),
  );
  const byId = new Map(views.map((v) => [v.id, v]));
  const { resolveLinksBatch } = await import("./links.js");
  const controls = views.filter((v) => v.kind === "control" && v.assessable);
  const linksById = await resolveLinksBatch(
    ctx,
    "requirement",
    controls.map((v) => v.id),
  );
  const rows: SoARow[] = [];
  for (const v of controls) {
    const s = states.get(v.id);
    const links = linksById.get(v.id) ?? [];
    const theme = v.parentId ? (byId.get(v.parentId)?.title ?? "") : "";
    rows.push({
      id: v.id,
      refId: v.refId,
      title: v.title,
      theme,
      applicable: v.applicable,
      justification: v.applicable
        ? (s?.inclusion_reason ?? (links.some((l) => l.type === "risk") ? "Risk treatment" : ""))
        : (s?.exclusion_reason ?? ""),
      status: v.status,
      depth: v.depth,
      owner: v.ownerId ? (users.get(v.ownerId) ?? "") : "",
      implementation: s?.implementation_note ?? "",
      linked: links.map((l) => `${l.typeLabel}: ${l.title}`),
      tags: v.tags,
      approved: !!s?.approved_at,
    });
  }
  const applicable = rows.filter((r) => r.applicable);
  return {
    framework: fw,
    generatedAt: new Date().toISOString(),
    rows,
    summary: {
      total: rows.length,
      applicable: applicable.length,
      excluded: rows.length - applicable.length,
      implemented: applicable.filter((r) => r.status === "implemented").length,
      missingJustification: rows.filter((r) => !r.applicable && !r.justification).length,
    },
  };
}

export function soaToCsv(soa: { rows: SoARow[] }): string {
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = [
    "Ref",
    "Title",
    "Theme",
    "Applicable",
    "Justification",
    "Status",
    "Depth",
    "Owner",
    "Implementation",
    "Linked",
  ];
  const lines = soa.rows.map((r) =>
    [
      r.refId,
      r.title,
      r.theme,
      r.applicable ? "Yes" : "No",
      r.justification,
      r.status,
      r.depth,
      r.owner,
      r.implementation,
      r.linked.join(" | "),
    ]
      .map(esc)
      .join(","),
  );
  return [head.join(","), ...lines].join("\n");
}

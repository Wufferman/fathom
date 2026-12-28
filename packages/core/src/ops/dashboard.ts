import { z } from "zod";
import { defineOp, type NextAction, type OpContext, type ReviewInput } from "../kernel.js";
import { loadRequirements, type FrameworkRow } from "./frameworks.js";
import type { ExternalRefRow } from "./documents.js";
import { getOrg } from "./system.js";

export async function coreNextActions(ctx: OpContext): Promise<NextAction[]> {
  const out: NextAction[] = [];
  const now = Date.now();
  const org = await getOrg(ctx);
  if (!org.settings?.setupComplete)
    out.push({
      id: "setup",
      title: "Finish the setup wizard",
      priority: 100,
      href: "/setup",
      module: "core",
    });

  const items = await ctx.store.table("checklist_item").list({}, { orderBy: [{ column: "sort" }] });
  const linked = new Set(
    (await ctx.store.table("link").list({ from_type: "checklist" })).map((l) => String(l.from_id)),
  );
  const missing = items.filter((i) => !linked.has(String(i.key)));
  if (missing.length)
    out.push({
      id: "checklist",
      title: `Link mandatory document: ${String(missing[0]!.title)}`,
      detail: `${missing.length} of ${items.length} mandatory documented-information items not yet linked (clause ${String(missing[0]!.clause)})`,
      priority: 80,
      href: "/checklist",
      module: "core",
    });

  const reqs = await loadRequirements(ctx);
  const noOwner = reqs.filter((r) => r.assessable && r.applicable && r.depth >= 2 && !r.ownerId);
  if (noOwner.length)
    out.push({
      id: "owners",
      title: `Assign owners to ${noOwner.length} requirement${noOwner.length === 1 ? "" : "s"}`,
      detail: `e.g. ${noOwner[0]!.refId} ${noOwner[0]!.title}`,
      priority: 55,
      href: `/requirements/${noOwner[0]!.id}`,
      module: "core",
    });
  const overdueReq = reqs.filter((r) => r.applicable && r.nextReviewAt && Date.parse(r.nextReviewAt) < now);
  for (const r of overdueReq.slice(0, 3))
    out.push({
      id: `rev:${r.id}`,
      title: `Review ${r.refId} ${r.title}`,
      detail: `Review was due ${r.nextReviewAt!.slice(0, 10)}`,
      priority: 70,
      href: `/requirements/${r.id}`,
      module: "core",
    });
  const notStarted = reqs.filter(
    (r) => r.assessable && r.applicable && r.status === "not_started" && r.kind === "clause",
  );
  if (notStarted.length)
    out.push({
      id: "clauses",
      title: `Start clause ${notStarted[0]!.refId}: ${notStarted[0]!.title}`,
      detail: `${notStarted.length} mandatory clause requirements not started`,
      priority: 60,
      href: `/requirements/${notStarted[0]!.id}`,
      module: "core",
    });

  for (const d of await ctx.store.table("document").list())
    if (d.next_review_at && Date.parse(String(d.next_review_at)) < now && d.status !== "retired")
      out.push({
        id: `doc:${d.id}`,
        title: `Review document: ${String(d.title)}`,
        detail: `Due ${String(d.next_review_at).slice(0, 10)}`,
        priority: 65,
        href: `/documents/${d.id}`,
        module: "core",
      });

  for (const t of await ctx.store.table("task").list())
    if (t.status !== "done" && t.due_at && Date.parse(String(t.due_at)) < now + 7 * 864e5)
      out.push({
        id: `task:${t.id}`,
        title: String(t.title),
        detail: `${Date.parse(String(t.due_at)) < now ? "Overdue" : "Due"} ${String(t.due_at).slice(0, 10)}`,
        priority: Date.parse(String(t.due_at)) < now ? 75 : 50,
        href: `/tasks/${t.id}`,
        module: "core",
      });

  const docsByRef = new Map(
    (await ctx.store.table("document").list({ kind: "external" })).map((d) => [String(d.external_ref_id), d]),
  );
  for (const r of await ctx.store.table<ExternalRefRow>("external_ref").list())
    if (!r.follow_latest && r.version_id && r.last_seen_version && r.version_id !== r.last_seen_version) {
      const doc = docsByRef.get(r.id);
      out.push({
        id: `ext:${r.id}`,
        title: `Newer version of “${r.title}” available`,
        detail: `Pinned v${r.version_id}, latest v${r.last_seen_version}`,
        priority: 40,
        href: doc ? `/documents/${doc.id}` : "/documents",
        module: "core",
      });
    }
  return out;
}

export const dashboardOps = [
  defineOp({
    name: "dashboard.get",
    method: "GET",
    path: "/dashboard",
    input: z.object({}),
    async handler(ctx) {
      const actions: NextAction[] = await coreNextActions(ctx);
      const metrics: {
        key: string;
        label: string;
        value: number;
        tone?: "ok" | "warn" | "bad";
        href?: string;
        module: string;
      }[] = [];
      for (const m of ctx.kernel.enabledModules()) {
        if (m.nextActions) actions.push(...(await m.nextActions(ctx)));
        if (m.metrics) metrics.push(...(await m.metrics(ctx)).map((x) => ({ ...x, module: m.id })));
      }
      actions.sort((a, b) => b.priority - a.priority);
      const fws = await ctx.store
        .table<FrameworkRow>("framework")
        .list({ enabled: true }, { orderBy: [{ column: "id" }] });
      const reqs = await loadRequirements(ctx);
      const progress = fws.map((f) => {
        const own = reqs.filter((r) => r.frameworkId === f.id);
        const roots = new Set(own.filter((r) => r.parentId === null).map((r) => r.id));
        const level2 = own.filter((r) => r.parentId && roots.has(r.parentId) && r.progress && !r.assessable);
        const pick = level2.length ? level2 : own.filter((r) => r.parentId === null && r.progress);
        return {
          framework: { id: f.id, name: f.name },
          themes: pick.map((r) => ({ id: r.id, refId: r.refId, title: r.title, ...r.progress! })),
        };
      });
      const items = await ctx.store.table("checklist_item").count();
      const linked = new Set(
        (await ctx.store.table("link").list({ from_type: "checklist" })).map((l) => String(l.from_id)),
      ).size;
      const depthCounts = [0, 0, 0, 0];
      for (const r of reqs) if (r.assessable) depthCounts[r.depth]!++;
      return {
        actions,
        metrics,
        progress,
        checklist: { total: items, satisfied: Math.min(linked, items) },
        depthCounts,
      };
    },
  }),
  defineOp({
    name: "managementReview.inputs",
    method: "GET",
    path: "/management-review/inputs",
    permission: "requirements.read",
    input: z.object({}),
    async handler(ctx) {
      const inputs: ReviewInput[] = [];
      const reqs = await loadRequirements(ctx);
      const ass = reqs.filter((r) => r.assessable && r.applicable);
      inputs.push({
        key: "f_objectives",
        title: "Status of the ISMS implementation",
        items: [
          { label: "Applicable requirements", value: ass.length },
          { label: "Implemented", value: ass.filter((r) => r.status === "implemented").length },
          { label: "In progress", value: ass.filter((r) => r.status === "in_progress").length },
        ],
      });
      for (const m of ctx.kernel.enabledModules())
        if (m.reviewInputs) inputs.push(...(await m.reviewInputs(ctx)));
      return inputs;
    },
  }),
];

import { z } from "zod";
import {
  addMonths,
  AppError,
  defineEntityModule,
  defineOp,
  newId,
  notFound,
  nowIso,
  overdueActions,
  type EntityDef,
} from "@fathom/core";

export const policyEntity: EntityDef = {
  type: "policy",
  table: "policy",
  label: "Policy",
  labelPlural: "Policies",
  titleField: "title",
  area: "policies",
  route: "/policies",
  fields: [
    { name: "title", type: "text", label: "Title", required: true, list: true },
    { name: "version_label", type: "text", label: "Version", list: true, default: "1.0" },
    { name: "owner_id", type: "user", label: "Owner", list: true },
    {
      name: "status",
      type: "enum",
      label: "Status",
      options: ["draft", "in_review", "approved", "retired"],
      list: true,
      default: "draft",
    },
    {
      name: "requires_acknowledgement",
      type: "bool",
      label: "Staff must acknowledge",
      minExperience: "standard",
    },
    {
      name: "review_cycle_months",
      type: "number",
      label: "Review cycle (months)",
      min: 1,
      max: 60,
      minExperience: "standard",
      default: 12,
    },
    { name: "next_review_at", type: "date", label: "Next review", list: true },
    { name: "summary", type: "longtext", label: "Summary" },
    { name: "body", type: "longtext", label: "Policy text (Markdown)", minExperience: "standard" },
  ],
  computedColumns: [
    { name: "approved_by", type: "id", label: "Approved by" },
    { name: "approved_at", type: "timestamp", label: "Approved at", list: true },
  ],
};

export const acknowledgementEntity: EntityDef = {
  type: "policy_ack",
  table: "policy_ack",
  label: "Acknowledgement",
  labelPlural: "Acknowledgements",
  titleField: "policy_id",
  area: "policies",
  route: "/policies/acks",
  fields: [
    { name: "policy_id", type: "ref", ref: "policy", label: "Policy", required: true, list: true },
    { name: "user_id", type: "user", label: "Person", required: true, list: true },
    { name: "version_label", type: "text", label: "Version", list: true },
    { name: "acknowledged_at", type: "date", label: "Acknowledged", list: true },
  ],
};

export const policiesModule = defineEntityModule({
  id: "policies",
  version: "0.1.0",
  displayName: "Policies",
  description: "Author, approve and publish internal policies; track staff acknowledgement (5.2, A.5.1).",
  category: "governance",
  area: "policies",
  defaultEnabled: true,
  entities: [policyEntity, acknowledgementEntity],
  extraPermissions: [{ id: "policies.approve", description: "Approve policies" }],
  ops: [
    defineOp({
      name: "policies.approve",
      method: "POST",
      path: "/policies/policy/:id/approve",
      permission: "policies.approve",
      input: z.object({ id: z.string() }),
      async handler(ctx, { id }) {
        const repo = ctx.store.table("policy");
        const p = await repo.get(id);
        if (!p) throw notFound("Policy");
        const cycle = Number(p.review_cycle_months ?? 12);
        const patch = {
          status: "approved",
          approved_by: ctx.actor!.userId,
          approved_at: nowIso(),
          next_review_at: addMonths(nowIso(), cycle),
        };
        await repo.update(id, ctx.stamp(patch));
        await ctx.audit("policy.approve", "policy", id, { version: p.version_label });
        return { ...p, ...patch };
      },
    }),
    defineOp({
      name: "policies.acknowledge",
      method: "POST",
      path: "/policies/policy/:id/acknowledge",
      permission: "policies.read",
      input: z.object({ id: z.string() }),
      async handler(ctx, { id }) {
        const p = await ctx.store.table("policy").get(id);
        if (!p) throw notFound("Policy");
        if (p.status !== "approved")
          throw new AppError("not_approved", "Only approved policies can be acknowledged", 400);
        const repo = ctx.store.table("policy_ack");
        const existing = await repo.find({
          policy_id: id,
          user_id: ctx.actor!.userId,
          version_label: p.version_label,
        });
        if (existing) return existing;
        const row = ctx.stamp(
          {
            id: newId(),
            policy_id: id,
            user_id: ctx.actor!.userId,
            version_label: p.version_label,
            acknowledged_at: nowIso(),
          },
          true,
        );
        await repo.insert(row);
        await ctx.audit("policy.acknowledge", "policy", id, { version: p.version_label });
        return row;
      },
    }),
  ],
  async nextActions(ctx) {
    const out = await overdueActions(ctx, policyEntity, "next_review_at", "policies", {
      label: "Review policy",
      priority: 64,
      openWhere: (r) => r.status !== "retired",
    });
    for (const p of await ctx.store
      .table("policy")
      .list({ status: "approved", requires_acknowledgement: true })) {
      const ack = await ctx.store
        .table("policy_ack")
        .find({ policy_id: p.id, user_id: ctx.actor!.userId, version_label: p.version_label });
      if (!ack)
        out.push({
          id: `policy:${p.id}:ack`,
          title: `Read and acknowledge “${String(p.title)}”`,
          priority: 52,
          href: `/policies/${p.id}`,
          module: "policies",
        });
    }
    return out;
  },
});
export default policiesModule;

import { z } from "zod";
import { defineEntityModule, defineOp, notFound, type EntityDef } from "@fathom/core";

export const reviewEntity: EntityDef = {
  type: "management_review",
  table: "management_review",
  label: "Management review",
  labelPlural: "Management reviews",
  titleField: "title",
  area: "management_review",
  route: "/management-review",
  sort: { column: "held_at", direction: "desc" },
  fields: [
    { name: "title", type: "text", label: "Review", required: true, list: true },
    { name: "held_at", type: "date", label: "Date", required: true, list: true },
    { name: "attendees", type: "text", label: "Attendees" },
    {
      name: "status",
      type: "enum",
      label: "Status",
      options: ["planned", "held", "minutes_approved"],
      list: true,
      default: "planned",
    },
    { name: "decisions", type: "longtext", label: "Decisions on improvement and changes (9.3.3)" },
    { name: "actions", type: "longtext", label: "Actions" },
  ],
  computedColumns: [
    { name: "inputs", type: "json", label: "Inputs snapshot" },
    { name: "inputs_at", type: "timestamp", label: "Inputs captured" },
  ],
};

export const managementReviewModule = defineEntityModule({
  id: "management-review",
  version: "0.1.0",
  displayName: "Management review",
  description: "Management review agenda with inputs auto-built from the other modules (9.3).",
  category: "governance",
  area: "management_review",
  entities: [reviewEntity],
  ops: [
    defineOp({
      name: "management_review.captureInputs",
      method: "POST",
      path: "/management-review/:id/capture-inputs",
      permission: "management_review.write",
      input: z.object({ id: z.string() }),
      async handler(ctx, { id }) {
        const repo = ctx.store.table("management_review");
        const r = await repo.get(id);
        if (!r) throw notFound("Management review");
        const inputs = await ctx.call("managementReview.inputs", {});
        const patch = { inputs, inputs_at: new Date().toISOString() };
        await repo.update(id, ctx.stamp(patch));
        await ctx.audit("management_review.capture_inputs", "management_review", id);
        return { ...r, ...patch };
      },
    }),
  ],
  async nextActions(ctx) {
    const last = (
      await ctx.store
        .table("management_review")
        .list({}, { orderBy: [{ column: "held_at", direction: "desc" }], limit: 1 })
    )[0];
    if (!last || Date.parse(String(last.held_at)) < Date.now() - 365 * 864e5)
      return [
        {
          id: "mr:due",
          title: "Hold a management review",
          detail: last ? `Last held ${String(last.held_at).slice(0, 10)}` : "None recorded yet",
          priority: 69,
          href: "/management-review",
          module: "management-review",
        },
      ];
    return [];
  },
});
export default managementReviewModule;

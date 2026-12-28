import { defineEntityModule, overdueActions, type EntityDef } from "@fathom/core";

export const objectiveEntity: EntityDef = {
  type: "objective",
  table: "objective",
  label: "Objective",
  labelPlural: "Objectives",
  titleField: "title",
  area: "objectives",
  route: "/objectives",
  fields: [
    { name: "title", type: "text", label: "Objective", required: true, list: true },
    { name: "owner_id", type: "user", label: "Owner", list: true },
    { name: "target", type: "text", label: "Target / success measure", list: true },
    { name: "due_at", type: "date", label: "Due", list: true },
    {
      name: "status",
      type: "enum",
      label: "Status",
      options: ["planned", "on_track", "at_risk", "achieved", "missed"],
      list: true,
      default: "planned",
    },
    { name: "plan", type: "longtext", label: "What, resources, responsibility (6.2)" },
  ],
};

export const metricEntity: EntityDef = {
  type: "metric",
  table: "metric",
  label: "Metric",
  labelPlural: "Metrics",
  titleField: "name",
  area: "objectives",
  route: "/objectives/metrics",
  fields: [
    { name: "name", type: "text", label: "Metric", required: true, list: true },
    { name: "objective_id", type: "ref", ref: "objective", label: "Objective", list: true },
    { name: "unit", type: "text", label: "Unit", list: true },
    { name: "target_value", type: "number", label: "Target", list: true },
    {
      name: "direction",
      type: "enum",
      label: "Better when",
      options: ["higher", "lower"],
      default: "higher",
    },
    { name: "latest_value", type: "number", label: "Latest value", list: true },
    { name: "measured_at", type: "date", label: "Measured", list: true },
    { name: "method", type: "longtext", label: "Method (9.1)", minExperience: "standard" },
  ],
};

export const objectivesModule = defineEntityModule({
  id: "objectives",
  version: "0.1.0",
  displayName: "Objectives & metrics",
  description: "Security objectives, KPIs and measurements (6.2, 9.1).",
  category: "governance",
  area: "objectives",
  entities: [objectiveEntity, metricEntity],
  nextActions: (ctx) =>
    overdueActions(ctx, objectiveEntity, "due_at", "objectives", {
      label: "Objective due",
      priority: 54,
      openWhere: (r) => !["achieved", "missed"].includes(String(r.status)),
    }),
  async reviewInputs(ctx) {
    const o = await ctx.store.table("objective").list();
    return [
      {
        key: "d_objectives",
        title: "Fulfilment of information security objectives",
        items: o.map((x) => ({ label: String(x.title), value: String(x.status) })),
      },
    ];
  },
});
export default objectivesModule;

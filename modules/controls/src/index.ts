import { addMonths, defineEntityModule, type EntityDef } from "@fathom/core";
import { overdueActions } from "@fathom/module-sdk";

export const controlEntity: EntityDef = {
  type: "control",
  table: "control",
  label: "Control",
  labelPlural: "Controls",
  titleField: "name",
  area: "controls",
  route: "/controls",
  fields: [
    { name: "name", type: "text", label: "Control", required: true, list: true },
    { name: "description", type: "longtext", label: "How it works" },
    { name: "owner_id", type: "user", label: "Owner", list: true },
    {
      name: "status",
      type: "enum",
      label: "Status",
      options: ["planned", "implemented", "operating", "retired"],
      list: true,
      default: "planned",
    },
    {
      name: "control_kind",
      type: "enum",
      label: "Kind",
      options: ["technical", "organisational", "physical", "people"],
      minExperience: "standard",
    },
    {
      name: "test_frequency_months",
      type: "number",
      label: "Test every (months)",
      min: 1,
      max: 36,
      minExperience: "standard",
    },
    { name: "last_tested_at", type: "date", label: "Last tested", minExperience: "standard" },
    {
      name: "effectiveness",
      type: "enum",
      label: "Effectiveness",
      options: ["unknown", "effective", "partially_effective", "ineffective"],
      list: true,
      minExperience: "standard",
      default: "unknown",
    },
  ],
  computedColumns: [{ name: "next_test_at", type: "timestamp", label: "Next test", list: true }],
  compute(row) {
    const f = Number(row.test_frequency_months ?? 0);
    return { next_test_at: f && row.last_tested_at ? addMonths(String(row.last_tested_at), f) : null };
  },
};

export const controlTestEntity: EntityDef = {
  type: "control_test",
  table: "control_test",
  label: "Control test",
  labelPlural: "Control tests",
  titleField: "title",
  area: "controls",
  route: "/controls/tests",
  sort: { column: "tested_at", direction: "desc" },
  fields: [
    { name: "title", type: "text", label: "Test", required: true, list: true },
    { name: "control_id", type: "ref", ref: "control", label: "Control", required: true, list: true },
    { name: "tested_at", type: "date", label: "Tested at", required: true, list: true },
    { name: "tester_id", type: "user", label: "Tester", list: true },
    {
      name: "result",
      type: "enum",
      label: "Result",
      options: ["pass", "partial", "fail"],
      list: true,
      required: true,
    },
    { name: "notes", type: "longtext", label: "Notes / method" },
  ],
  async validate(row, ctx) {
    // keep the parent control's test date and effectiveness in sync
    const c = await ctx.store.table("control").get(String(row.control_id));
    if (!c) return;
    const effectiveness =
      row.result === "pass" ? "effective" : row.result === "partial" ? "partially_effective" : "ineffective";
    const last =
      c.last_tested_at && String(c.last_tested_at) > String(row.tested_at) ? c.last_tested_at : row.tested_at;
    const f = Number(c.test_frequency_months ?? 0);
    await ctx.store
      .table("control")
      .update(c.id, {
        last_tested_at: last,
        effectiveness,
        next_test_at: f ? addMonths(String(last), f) : null,
      });
  },
};

export const controlsModule = defineEntityModule({
  id: "controls",
  version: "0.1.0",
  displayName: "Controls",
  description: "Internal controls that implement requirements, with test schedule and results (SoA, 9.1).",
  category: "assurance",
  area: "controls",
  defaultEnabled: true,
  entities: [controlEntity, controlTestEntity],
  async nextActions(ctx) {
    return overdueActions(ctx, controlEntity, "next_test_at", "controls", {
      label: "Test control",
      priority: 58,
      openWhere: (r) => r.status !== "retired",
    });
  },
  async metrics(ctx) {
    const rows = await ctx.store.table("control").list();
    const bad = rows.filter((r) => r.effectiveness === "ineffective").length;
    return [
      {
        key: "controls.ineffective",
        label: "Ineffective controls",
        value: bad,
        tone: bad ? "bad" : "ok",
        href: "/controls",
      },
    ];
  },
  async reviewInputs(ctx) {
    const tests = await ctx.store.table("control_test").list();
    return [
      {
        key: "d_monitoring",
        title: "Monitoring and measurement results (control tests)",
        items: [
          { label: "Tests recorded", value: tests.length },
          { label: "Failed", value: tests.filter((t) => t.result === "fail").length },
          { label: "Partial", value: tests.filter((t) => t.result === "partial").length },
        ],
      },
    ];
  },
});
export default controlsModule;

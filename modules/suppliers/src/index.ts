import { addMonths, defineEntityModule, overdueActions, type EntityDef } from "@fathom/core";

export const supplierEntity: EntityDef = {
  type: "supplier",
  table: "supplier",
  label: "Supplier",
  labelPlural: "Suppliers",
  titleField: "name",
  area: "suppliers",
  route: "/suppliers",
  fields: [
    { name: "name", type: "text", label: "Supplier", required: true, list: true },
    { name: "service", type: "text", label: "Service provided", list: true },
    {
      name: "criticality",
      type: "enum",
      label: "Criticality",
      options: ["low", "medium", "high"],
      list: true,
      default: "medium",
    },
    { name: "data_access", type: "bool", label: "Processes our data", list: true },
    { name: "cloud_service", type: "bool", label: "Cloud service (A.5.23)", minExperience: "standard" },
    { name: "owner_id", type: "user", label: "Relationship owner" },
    { name: "contract_end_at", type: "date", label: "Contract end", minExperience: "standard" },
    {
      name: "assessment_cycle_months",
      type: "number",
      label: "Assess every (months)",
      min: 1,
      max: 60,
      default: 12,
      minExperience: "standard",
    },
    { name: "last_assessed_at", type: "date", label: "Last assessed", list: true },
    { name: "notes", type: "longtext", label: "Notes" },
  ],
  computedColumns: [{ name: "next_assessment_at", type: "timestamp", label: "Next assessment", list: true }],
  compute(row) {
    const c = Number(row.assessment_cycle_months ?? 12);
    return { next_assessment_at: row.last_assessed_at ? addMonths(String(row.last_assessed_at), c) : null };
  },
};

export const supplierAssessmentEntity: EntityDef = {
  type: "supplier_assessment",
  table: "supplier_assessment",
  label: "Supplier assessment",
  labelPlural: "Supplier assessments",
  titleField: "title",
  area: "suppliers",
  route: "/suppliers/assessments",
  sort: { column: "assessed_at", direction: "desc" },
  fields: [
    { name: "title", type: "text", label: "Assessment", required: true, list: true },
    { name: "supplier_id", type: "ref", ref: "supplier", label: "Supplier", required: true, list: true },
    { name: "assessed_at", type: "date", label: "Assessed", required: true, list: true },
    {
      name: "result",
      type: "enum",
      label: "Result",
      options: ["approved", "approved_with_conditions", "rejected"],
      list: true,
    },
    { name: "notes", type: "longtext", label: "Findings / conditions" },
  ],
  async validate(row, ctx) {
    const s = await ctx.store.table("supplier").get(String(row.supplier_id));
    if (!s) return;
    if (!s.last_assessed_at || String(s.last_assessed_at) < String(row.assessed_at)) {
      const c = Number(s.assessment_cycle_months ?? 12);
      await ctx.store
        .table("supplier")
        .update(s.id, {
          last_assessed_at: row.assessed_at,
          next_assessment_at: addMonths(String(row.assessed_at), c),
        });
    }
  },
};

export const suppliersModule = defineEntityModule({
  id: "suppliers",
  version: "0.1.0",
  displayName: "Suppliers",
  description: "Supplier register, security assessments and contract dates (A.5.19–5.23).",
  category: "operations",
  area: "suppliers",
  entities: [supplierEntity, supplierAssessmentEntity],
  async nextActions(ctx) {
    const out = await overdueActions(ctx, supplierEntity, "next_assessment_at", "suppliers", {
      label: "Assess supplier",
      priority: 57,
    });
    for (const s of await ctx.store.table("supplier").list({ criticality: "high", last_assessed_at: null }))
      out.push({
        id: `sup:${s.id}:new`,
        title: `Assess critical supplier ${String(s.name)}`,
        priority: 63,
        href: `/suppliers/${s.id}`,
        module: "suppliers",
      });
    return out;
  },
});
export default suppliersModule;

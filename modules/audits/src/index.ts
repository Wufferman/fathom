import { defineEntityModule, overdueActions, type EntityDef } from "@fathom/core";

export const auditEntity: EntityDef = {
  type: "audit",
  table: "audit",
  label: "Audit",
  labelPlural: "Audits",
  titleField: "title",
  area: "audits",
  route: "/audits",
  sort: { column: "planned_at", direction: "desc" },
  fields: [
    { name: "title", type: "text", label: "Audit", required: true, list: true },
    {
      name: "audit_type",
      type: "enum",
      label: "Type",
      options: ["internal", "external", "certification", "supplier"],
      list: true,
      default: "internal",
    },
    { name: "scope", type: "longtext", label: "Scope and criteria" },
    { name: "planned_at", type: "date", label: "Planned", list: true },
    { name: "completed_at", type: "date", label: "Completed", list: true },
    { name: "lead_auditor_id", type: "user", label: "Lead auditor", list: true },
    {
      name: "status",
      type: "enum",
      label: "Status",
      options: ["planned", "in_progress", "reported", "closed"],
      list: true,
      default: "planned",
    },
    { name: "conclusion", type: "longtext", label: "Conclusion" },
  ],
};

export const findingEntity: EntityDef = {
  type: "finding",
  table: "finding",
  label: "Finding",
  labelPlural: "Findings",
  titleField: "title",
  area: "findings",
  route: "/audits/findings",
  fields: [
    { name: "title", type: "text", label: "Finding", required: true, list: true },
    { name: "audit_id", type: "ref", ref: "audit", label: "Audit", required: true, list: true },
    {
      name: "finding_type",
      type: "enum",
      label: "Type",
      options: ["major_nc", "minor_nc", "observation", "opportunity"],
      list: true,
      required: true,
    },
    { name: "clause", type: "text", label: "Clause / control", list: true },
    { name: "description", type: "longtext", label: "Description and objective evidence" },
    {
      name: "status",
      type: "enum",
      label: "Status",
      options: ["open", "addressed", "verified"],
      list: true,
      default: "open",
    },
  ],
};

export const auditsModule = defineEntityModule({
  id: "audits",
  version: "0.1.0",
  displayName: "Audits",
  description: "Internal audit programme, audits and findings (9.2). Auditors can record findings.",
  category: "assurance",
  area: "audits",
  entities: [auditEntity, findingEntity],
  extraPermissions: [
    { id: "findings.read", description: "View audit findings" },
    { id: "findings.write", description: "Record audit findings" },
  ],
  async nextActions(ctx) {
    const out = await overdueActions(ctx, auditEntity, "planned_at", "audits", {
      label: "Conduct audit",
      priority: 66,
      openWhere: (r) => r.status === "planned",
    });
    const open = await ctx.store
      .table("finding")
      .count({ status: "open", finding_type: { in: ["major_nc", "minor_nc"] } });
    if (open)
      out.push({
        id: "findings:open",
        title: `${open} open nonconformity finding${open === 1 ? "" : "s"}`,
        priority: 74,
        href: "/audits/findings",
        module: "audits",
      });
    return out;
  },
  async reviewInputs(ctx) {
    const f = await ctx.store.table("finding").list();
    return [
      {
        key: "d_audit",
        title: "Audit results",
        items: [
          {
            label: "Audits completed",
            value: await ctx.store.table("audit").count({ status: { in: ["reported", "closed"] } }),
          },
          { label: "Major NCs", value: f.filter((x) => x.finding_type === "major_nc").length },
          { label: "Minor NCs", value: f.filter((x) => x.finding_type === "minor_nc").length },
          { label: "Open findings", value: f.filter((x) => x.status === "open").length },
        ],
      },
    ];
  },
});
export default auditsModule;

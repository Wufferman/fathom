import { z } from "zod";
import { defineEntityModule, overdueActions, type EntityDef } from "@fathom/core";

export const capaSettings = z.object({
  /** "external": the QMS is the system of record; NCs link to the QMS CAPA document via a connector reference. */
  mode: z.enum(["internal", "external"]).default("internal"),
});

export const ncEntity: EntityDef = {
  type: "nonconformity",
  table: "nonconformity",
  label: "Nonconformity",
  labelPlural: "Nonconformities",
  titleField: "title",
  area: "capa",
  route: "/capa",
  sort: { column: "raised_at", direction: "desc" },
  fields: [
    { name: "title", type: "text", label: "Nonconformity", required: true, list: true },
    {
      name: "source",
      type: "enum",
      label: "Source",
      options: ["audit", "incident", "review", "complaint", "other"],
      list: true,
      default: "audit",
    },
    { name: "finding_id", type: "ref", ref: "finding", label: "Audit finding", minExperience: "standard" },
    { name: "raised_at", type: "date", label: "Raised", required: true, list: true },
    { name: "owner_id", type: "user", label: "Owner", list: true },
    { name: "description", type: "longtext", label: "Description" },
    { name: "correction", type: "longtext", label: "Immediate correction" },
    { name: "root_cause", type: "longtext", label: "Root cause", minExperience: "standard" },
    { name: "due_at", type: "date", label: "Due", list: true },
    {
      name: "status",
      type: "enum",
      label: "Status",
      options: ["open", "action_planned", "effectiveness_check", "closed"],
      list: true,
      default: "open",
    },
    {
      name: "qms_document_id",
      type: "ref",
      ref: "document",
      label: "QMS CAPA record (external mode)",
      minExperience: "standard",
    },
  ],
};

export const actionEntity: EntityDef = {
  type: "corrective_action",
  table: "corrective_action",
  label: "Corrective action",
  labelPlural: "Corrective actions",
  titleField: "action",
  area: "capa",
  route: "/capa/actions",
  fields: [
    { name: "action", type: "text", label: "Action", required: true, list: true },
    {
      name: "nonconformity_id",
      type: "ref",
      ref: "nonconformity",
      label: "Nonconformity",
      required: true,
      list: true,
    },
    { name: "owner_id", type: "user", label: "Owner", list: true },
    { name: "due_at", type: "date", label: "Due", list: true },
    {
      name: "status",
      type: "enum",
      label: "Status",
      options: ["open", "done", "verified"],
      list: true,
      default: "open",
    },
    { name: "effectiveness_check", type: "longtext", label: "Effectiveness check" },
    { name: "effective", type: "bool", label: "Effective", list: true },
  ],
};

export const capaModule = defineEntityModule({
  id: "capa",
  version: "0.1.0",
  displayName: "Nonconformities & CAPA",
  description:
    "Nonconformities, root cause, corrective actions and effectiveness checks (10.2). External mode links to the QMS CAPA record.",
  category: "assurance",
  area: "capa",
  dependsOn: [{ id: "audits", optional: true }],
  settingsSchema: capaSettings,
  entities: [ncEntity, actionEntity],
  async nextActions(ctx) {
    return [
      ...(await overdueActions(ctx, ncEntity, "due_at", "capa", {
        label: "Overdue nonconformity",
        priority: 76,
        openWhere: (r) => r.status !== "closed",
      })),
      ...(await overdueActions(ctx, actionEntity, "due_at", "capa", {
        label: "Overdue corrective action",
        priority: 73,
        openWhere: (r) => r.status === "open",
      })),
    ];
  },
  async metrics(ctx) {
    const open = await ctx.store.table("nonconformity").count({ status: { ne: "closed" } });
    return [
      {
        key: "capa.open",
        label: "Open nonconformities",
        value: open,
        tone: open ? "warn" : "ok",
        href: "/capa",
      },
    ];
  },
  async reviewInputs(ctx) {
    const nc = await ctx.store.table("nonconformity").list();
    const ca = await ctx.store.table("corrective_action").list();
    return [
      {
        key: "d_nc",
        title: "Nonconformities and corrective actions",
        items: [
          { label: "Open nonconformities", value: nc.filter((n) => n.status !== "closed").length },
          { label: "Closed", value: nc.filter((n) => n.status === "closed").length },
          { label: "Actions verified effective", value: ca.filter((a) => a.effective).length },
        ],
      },
    ];
  },
});
export default capaModule;

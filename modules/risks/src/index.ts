import { z } from "zod";
import {
  defineEntityModule,
  defineOp,
  overdueActions,
  type EntityDef,
  type OpContext,
} from "@fathom/module-sdk";

export const riskSettings = z.object({
  matrixSize: z.number().int().min(3).max(5).default(5),
  appetite: z.number().int().min(1).max(25).default(8),
  likelihoodLabels: z.array(z.string()).default(["Rare", "Unlikely", "Possible", "Likely", "Almost certain"]),
  impactLabels: z.array(z.string()).default(["Negligible", "Minor", "Moderate", "Major", "Severe"]),
});
export type RiskSettings = z.infer<typeof riskSettings>;

export const riskEntity: EntityDef = {
  type: "risk",
  table: "risk",
  label: "Risk",
  labelPlural: "Risks",
  titleField: "title",
  area: "risks",
  route: "/risks",
  sort: { column: "inherent_score", direction: "desc" },
  fields: [
    { name: "title", type: "text", label: "Risk", required: true, list: true },
    { name: "asset_id", type: "ref", ref: "asset", label: "Asset", minExperience: "standard" },
    { name: "threat", type: "text", label: "Threat", minExperience: "standard" },
    { name: "vulnerability", type: "text", label: "Vulnerability", minExperience: "standard" },
    { name: "likelihood", type: "number", label: "Likelihood", min: 1, max: 5, required: true, default: 3 },
    { name: "impact", type: "number", label: "Impact", min: 1, max: 5, required: true, default: 3 },
    {
      name: "treatment",
      type: "enum",
      label: "Treatment",
      options: ["mitigate", "accept", "transfer", "avoid", "undecided"],
      list: true,
      default: "undecided",
    },
    { name: "treatment_plan", type: "longtext", label: "Treatment plan" },
    {
      name: "residual_likelihood",
      type: "number",
      label: "Residual likelihood",
      min: 1,
      max: 5,
      minExperience: "standard",
    },
    {
      name: "residual_impact",
      type: "number",
      label: "Residual impact",
      min: 1,
      max: 5,
      minExperience: "standard",
    },
    { name: "owner_id", type: "user", label: "Risk owner", list: true },
    {
      name: "status",
      type: "enum",
      label: "Status",
      options: ["open", "treating", "accepted", "closed"],
      list: true,
      default: "open",
    },
    { name: "accepted_by", type: "user", label: "Accepted by (risk owner)", minExperience: "expert" },
    { name: "next_review_at", type: "date", label: "Next review", minExperience: "standard" },
    { name: "description", type: "longtext", label: "Description" },
  ],
  computedColumns: [
    { name: "inherent_score", type: "int", label: "Inherent", list: true },
    { name: "residual_score", type: "int", label: "Residual", list: true },
  ],
  async compute(row, ctx) {
    const s = await settings(ctx);
    const clamp = (v: unknown) =>
      v === null || v === undefined || v === "" ? null : Math.max(1, Math.min(s.matrixSize, Number(v)));
    const l = clamp(row.likelihood) ?? 1,
      i = clamp(row.impact) ?? 1;
    const rl = clamp(row.residual_likelihood),
      ri = clamp(row.residual_impact);
    return {
      likelihood: l,
      impact: i,
      residual_likelihood: rl,
      residual_impact: ri,
      inherent_score: l * i,
      residual_score: rl && ri ? rl * ri : null,
    };
  },
};

export async function settings(ctx: OpContext): Promise<RiskSettings> {
  return riskSettings.parse(await ctx.moduleSettings("risks"));
}

const effectiveScore = (r: Record<string, unknown>) => Number(r.residual_score ?? r.inherent_score ?? 0);

export const risksModule = defineEntityModule({
  id: "risks",
  version: "0.1.0",
  displayName: "Risks",
  description:
    "Risk register with configurable matrix, treatment and residual risk (6.1.2, 6.1.3, 8.2, 8.3).",
  category: "risk",
  area: "risks",
  defaultEnabled: true,
  dependsOn: [{ id: "assets", optional: true }],
  settingsSchema: riskSettings,
  entities: [riskEntity],
  extraPermissions: [{ id: "risks.approve", description: "Accept risks on behalf of the organisation" }],
  ops: [
    defineOp({
      name: "risks.matrix",
      method: "GET",
      path: "/risks/matrix",
      permission: "risks.read",
      input: z.object({ residual: z.coerce.boolean().optional() }),
      async handler(ctx, { residual }) {
        const s = await settings(ctx);
        const rows = await ctx.store.table("risk").list({ status: { ne: "closed" } });
        const cells: Record<string, { id: string; title: string }[]> = {};
        for (const r of rows) {
          const l = Number(residual ? (r.residual_likelihood ?? r.likelihood) : r.likelihood);
          const i = Number(residual ? (r.residual_impact ?? r.impact) : r.impact);
          (cells[`${l}:${i}`] ??= []).push({ id: r.id, title: String(r.title) });
        }
        return { settings: s, cells, total: rows.length };
      },
    }),
  ],
  async nextActions(ctx) {
    const s = await settings(ctx);
    const rows = await ctx.store.table("risk").list({ status: { ne: "closed" } });
    const out = await overdueActions(ctx, riskEntity, "next_review_at", "risks", {
      label: "Review risk",
      priority: 62,
      openWhere: (r) => r.status !== "closed",
    });
    for (const r of rows
      .filter((x) => effectiveScore(x) > s.appetite && (x.treatment === "undecided" || !x.treatment))
      .slice(0, 3))
      out.push({
        id: `risk:${r.id}:treat`,
        title: `Decide treatment for “${String(r.title)}”`,
        detail: `Score ${effectiveScore(r)} above appetite ${s.appetite}`,
        priority: 72,
        href: `/risks/${r.id}`,
        module: "risks",
      });
    return out;
  },
  async metrics(ctx) {
    const s = await settings(ctx);
    const rows = await ctx.store.table("risk").list({ status: { ne: "closed" } });
    const above = rows.filter((r) => effectiveScore(r) > s.appetite).length;
    return [
      { key: "risks.open", label: "Open risks", value: rows.length, href: "/risks" },
      {
        key: "risks.above",
        label: "Above appetite",
        value: above,
        tone: above ? "bad" : "ok",
        href: "/risks/matrix",
      },
    ];
  },
  async reviewInputs(ctx) {
    const s = await settings(ctx);
    const rows = await ctx.store.table("risk").list();
    return [
      {
        key: "e_risk",
        title: "Results of risk assessment and status of risk treatment",
        items: [
          { label: "Open risks", value: rows.filter((r) => r.status !== "closed").length },
          {
            label: `Above appetite (> ${s.appetite})`,
            value: rows.filter((r) => r.status !== "closed" && effectiveScore(r) > s.appetite).length,
          },
          { label: "Treatment undecided", value: rows.filter((r) => r.treatment === "undecided").length },
          { label: "Accepted", value: rows.filter((r) => r.status === "accepted").length },
        ],
      },
    ];
  },
});
export default risksModule;

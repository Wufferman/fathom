import { defineEntityModule, type EntityDef } from "@fathom/core";

export const evidenceEntity: EntityDef = {
  type: "evidence",
  table: "evidence",
  label: "Evidence",
  labelPlural: "Evidence",
  titleField: "title",
  area: "evidence",
  route: "/evidence",
  sort: { column: "expires_at", direction: "asc" },
  fields: [
    { name: "title", type: "text", label: "Evidence", required: true, list: true },
    {
      name: "source",
      type: "enum",
      label: "Source",
      options: ["link", "document", "screenshot", "export", "attestation"],
      list: true,
      default: "link",
    },
    { name: "url", type: "text", label: "Link (URL)" },
    { name: "document_id", type: "ref", ref: "document", label: "Document (internal or QMS reference)" },
    { name: "owner_id", type: "user", label: "Owner", list: true },
    { name: "collected_at", type: "date", label: "Collected", required: true, list: true },
    {
      name: "freshness_days",
      type: "number",
      label: "Valid for (days)",
      min: 1,
      max: 1095,
      default: 365,
      minExperience: "standard",
    },
    { name: "description", type: "longtext", label: "Notes" },
  ],
  computedColumns: [{ name: "expires_at", type: "timestamp", label: "Expires", list: true }],
  compute(row) {
    const days = Number(row.freshness_days ?? 365);
    const base = row.collected_at ? Date.parse(String(row.collected_at)) : NaN;
    return { expires_at: Number.isNaN(base) ? null : new Date(base + days * 864e5).toISOString() };
  },
};

export const evidenceModule = defineEntityModule({
  id: "evidence",
  version: "0.1.0",
  displayName: "Evidence",
  description: "Evidence items (links, documents, QMS references) with freshness rules (7.5, 9.1).",
  category: "assurance",
  area: "evidence",
  defaultEnabled: true,
  entities: [evidenceEntity],
  async nextActions(ctx) {
    const soon = Date.now() + 30 * 864e5;
    return (await ctx.store.table("evidence").list())
      .filter((e) => e.expires_at && Date.parse(String(e.expires_at)) < soon)
      .map((e) => ({
        id: `evidence:${e.id}`,
        title: `Refresh evidence: ${String(e.title)}`,
        detail: `${Date.parse(String(e.expires_at)) < Date.now() ? "Expired" : "Expires"} ${String(e.expires_at).slice(0, 10)}`,
        priority: Date.parse(String(e.expires_at)) < Date.now() ? 68 : 48,
        href: `/evidence/${e.id}`,
        module: "evidence",
      }));
  },
  async metrics(ctx) {
    const rows = await ctx.store.table("evidence").list();
    const stale = rows.filter((e) => e.expires_at && Date.parse(String(e.expires_at)) < Date.now()).length;
    return [
      {
        key: "evidence.stale",
        label: "Stale evidence",
        value: stale,
        tone: stale ? "warn" : "ok",
        href: "/evidence",
      },
    ];
  },
});
export default evidenceModule;

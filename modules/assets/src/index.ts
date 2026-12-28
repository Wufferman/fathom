import { defineEntityModule, overdueActions, type EntityDef } from "@fathom/module-sdk";

export const assetEntity: EntityDef = {
  type: "asset",
  table: "asset",
  label: "Asset",
  labelPlural: "Assets",
  titleField: "name",
  area: "assets",
  route: "/assets",
  fields: [
    { name: "name", type: "text", label: "Name", required: true, list: true },
    {
      name: "asset_type",
      type: "enum",
      label: "Type",
      options: ["information", "software", "hardware", "service", "people", "site"],
      list: true,
      default: "information",
    },
    { name: "owner_id", type: "user", label: "Owner", list: true },
    {
      name: "classification",
      type: "enum",
      label: "Classification",
      options: ["public", "internal", "confidential", "restricted"],
      list: true,
      default: "internal",
    },
    {
      name: "criticality",
      type: "number",
      label: "Criticality (1–5)",
      min: 1,
      max: 5,
      list: true,
      minExperience: "standard",
    },
    { name: "location", type: "text", label: "Location / system", minExperience: "standard" },
    { name: "description", type: "longtext", label: "Description" },
    { name: "next_review_at", type: "date", label: "Next review", minExperience: "expert" },
    {
      name: "external_ref",
      type: "text",
      label: "Source reference",
      help: "Set by an integration (e.g. archlens); leave as is.",
      minExperience: "expert",
      addedIn: "0002_external_ref",
    },
  ],
};

export const assetsModule = defineEntityModule({
  id: "assets",
  version: "0.1.0",
  displayName: "Assets",
  description: "Inventory of information and associated assets, with owners and classification (A.5.9–5.13).",
  category: "risk",
  area: "assets",
  defaultEnabled: true,
  entities: [assetEntity],
  async nextActions(ctx) {
    const noOwner = (await ctx.store.table("asset").list({ owner_id: null })).length;
    const out = await overdueActions(ctx, assetEntity, "next_review_at", "assets", {
      label: "Review asset",
      priority: 45,
    });
    if (noOwner)
      out.push({
        id: "assets:owner",
        title: `${noOwner} asset${noOwner === 1 ? "" : "s"} without an owner`,
        priority: 45,
        href: "/assets",
        module: "assets",
      });
    return out;
  },
  async metrics(ctx) {
    return [
      { key: "assets", label: "Assets", value: await ctx.store.table("asset").count(), href: "/assets" },
    ];
  },
});
export default assetsModule;

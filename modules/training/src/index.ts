import { defineEntityModule, type EntityDef } from "@fathom/core";

export const trainingEntity: EntityDef = {
  type: "training",
  table: "training",
  label: "Training",
  labelPlural: "Trainings",
  titleField: "title",
  area: "training",
  route: "/training",
  fields: [
    { name: "title", type: "text", label: "Course / session", required: true, list: true },
    {
      name: "training_type",
      type: "enum",
      label: "Type",
      options: ["awareness", "role_based", "onboarding", "phishing_simulation", "external"],
      list: true,
      default: "awareness",
    },
    { name: "held_at", type: "date", label: "Date", list: true },
    { name: "mandatory", type: "bool", label: "Mandatory", list: true },
    { name: "description", type: "longtext", label: "Content" },
  ],
};

export const trainingRecordEntity: EntityDef = {
  type: "training_record",
  table: "training_record",
  label: "Training record",
  labelPlural: "Training records",
  titleField: "person_name",
  area: "training",
  route: "/training/records",
  fields: [
    { name: "person_name", type: "text", label: "Person", required: true, list: true },
    { name: "user_id", type: "user", label: "User account" },
    { name: "training_id", type: "ref", ref: "training", label: "Training", required: true, list: true },
    { name: "completed_at", type: "date", label: "Completed", list: true },
    {
      name: "result",
      type: "enum",
      label: "Result",
      options: ["completed", "passed", "failed", "absent"],
      list: true,
      default: "completed",
    },
  ],
};

export const trainingModule = defineEntityModule({
  id: "training",
  version: "0.1.0",
  displayName: "Awareness & training",
  description: "Courses, attendance and competence records (7.2, 7.3, A.6.3).",
  category: "governance",
  area: "training",
  entities: [trainingEntity, trainingRecordEntity],
  async metrics(ctx) {
    return [
      {
        key: "training.records",
        label: "Training records",
        value: await ctx.store.table("training_record").count(),
        href: "/training/records",
      },
    ];
  },
});
export default trainingModule;

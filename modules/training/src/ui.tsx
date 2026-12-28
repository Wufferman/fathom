import type { ModuleUi } from "@fathom/module-sdk";
export const trainingUi: ModuleUi = {
  moduleId: "training",
  nav: [
    { to: "/training", label: "nav.training", icon: "✎", group: "work" },
    {
      to: "/training/records",
      label: "nav.trainingRecords",
      icon: "☰",
      group: "work",
      minExperience: "standard",
    },
  ],
  entityPages: ["training_record", "training"],
};
export default trainingUi;

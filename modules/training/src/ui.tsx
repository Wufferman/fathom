import type { ModuleUi } from "@fathom/module-sdk";
export const trainingUi: ModuleUi = {
  moduleId: "training",
  nav: [
    { to: "/training", label: "nav.training", icon: "✎", area: "controls" },
    {
      to: "/training/records",
      label: "nav.trainingRecords",
      icon: "☰",
      area: "controls",
      minExperience: "standard",
    },
  ],
  entityPages: ["training_record", "training"],
};
export default trainingUi;

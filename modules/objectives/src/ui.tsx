import type { ModuleUi } from "@fathom/module-sdk";
export const objectivesUi: ModuleUi = {
  moduleId: "objectives",
  nav: [
    { to: "/objectives", label: "nav.objectives", icon: "◇", group: "assurance" },
    {
      to: "/objectives/metrics",
      label: "nav.metrics",
      icon: "∿",
      group: "assurance",
      minExperience: "standard",
    },
  ],
  entityPages: ["metric", "objective"],
};
export default objectivesUi;

import type { ModuleUi } from "@fathom/module-sdk";
export const objectivesUi: ModuleUi = {
  moduleId: "objectives",
  nav: [
    { to: "/objectives", label: "nav.objectives", icon: "◇", area: "audits" },
    {
      to: "/objectives/metrics",
      label: "nav.metrics",
      icon: "∿",
      area: "audits",
      minExperience: "standard",
    },
  ],
  entityPages: ["metric", "objective"],
};
export default objectivesUi;

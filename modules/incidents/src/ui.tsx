import type { ModuleUi } from "@fathom/module-sdk";
export const incidentsUi: ModuleUi = {
  moduleId: "incidents",
  nav: [{ to: "/incidents", label: "nav.incidents", icon: "⚡", group: "work" }],
  entityPages: ["incident"],
};
export default incidentsUi;

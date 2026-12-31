import type { ModuleUi } from "@fathom/module-sdk";
export const incidentsUi: ModuleUi = {
  moduleId: "incidents",
  nav: [{ to: "/incidents", label: "nav.incidents", icon: "⚡", area: "incidents" }],
  entityPages: ["incident"],
};
export default incidentsUi;

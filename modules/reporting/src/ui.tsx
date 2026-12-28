import type { ModuleUi } from "@fathom/module-sdk";
export const reportingUi: ModuleUi = {
  moduleId: "reporting",
  nav: [{ to: "/reports", label: "nav.reports", icon: "⎙", group: "assurance" }],
};
export default reportingUi;

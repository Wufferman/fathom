import type { ModuleUi } from "@fathom/module-sdk";
export const integrationsUi: ModuleUi = {
  moduleId: "integrations",
  nav: [
    {
      to: "/admin/connectors",
      label: "nav.connectors",
      icon: "⇌",
      area: "admin",
      minExperience: "standard",
    },
  ],
};
export default integrationsUi;

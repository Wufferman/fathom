import type { ModuleUi } from "@fathom/module-sdk";

export const assetsUi: ModuleUi = {
  moduleId: "assets",
  nav: [{ to: "/assets", label: "nav.assets", icon: "▣", area: "risks" }],
  entityPages: ["asset"],
};
export default assetsUi;

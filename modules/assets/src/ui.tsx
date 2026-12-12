import type { ModuleUi } from "@fathom/module-sdk";
import { Card, LinksPanel } from "@fathom/ui";

export const assetsUi: ModuleUi = {
  moduleId: "assets",
  nav: [{ to: "/assets", label: "nav.assets", icon: "▣", group: "work" }],
  entityPages: ["asset"],
  entityExtras: {
    asset: ({ id }) => (
      <Card>
        <LinksPanel type="asset" id={id} allow={["risk"]} title="Risks" writePerm="assets.write" />
      </Card>
    ),
  },
};
export default assetsUi;

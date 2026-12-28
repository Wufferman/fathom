import type { ModuleUi } from "@fathom/module-sdk";
import { LinksPanel } from "@fathom/ui";

export const evidenceUi: ModuleUi = {
  moduleId: "evidence",
  nav: [{ to: "/evidence", label: "nav.evidence", icon: "⎘", group: "assurance" }],
  entityPages: ["evidence"],
  requirementPanels: [
    {
      id: "evidence",
      title: "evidence.panel",
      minDepth: 2,
      component: ({ requirementId }) => (
        <LinksPanel
          type="requirement"
          id={requirementId}
          allow={["evidence", "document"]}
          title="Evidence & documents"
          relation="evidence"
        />
      ),
    },
  ],
};
export default evidenceUi;

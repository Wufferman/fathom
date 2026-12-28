import type { ModuleManifest } from "@fathom/core";

/** UI for QMS/DMS connectors: browse, pin/follow versions, change polling. Connector ops live in core. */
export const integrationsModule: ModuleManifest = {
  id: "integrations",
  version: "0.1.0",
  displayName: "Integrations (QMS / DMS)",
  description:
    "Reference documents in your QMS/DMS (e.g. SeedDMS) by ID and version and preview them inline — never copy them.",
  category: "integration",
  defaultEnabled: true,
  migrations: [],
  permissions: [{ id: "integrations.read", description: "Browse connected document sources" }],
};
export default integrationsModule;

import { z } from "zod";
import { defineOp, type ModuleManifest } from "./kernel.js";
import { coreMigrations } from "./tables.js";
import { authOps, auditOps, backupOps, moduleOps, orgOps, taskOps } from "./ops/system.js";
import { frameworkOps } from "./ops/frameworks.js";
import { linkOps } from "./ops/links.js";
import { documentOps } from "./ops/documents.js";
import { searchOps } from "./ops/search.js";
import { dashboardOps } from "./ops/dashboard.js";
import { brandingOps } from "./branding.js";
import { mailOps } from "./mail.js";

/** Core ops are registered as an always-on module ("core-api") so they share the op registry. */
export const coreApiModule: ModuleManifest = {
  id: "core-api",
  version: "0.1.0",
  displayName: "Core",
  description: "Organisation, users, frameworks, requirements, SoA, documents, links, tasks and audit trail.",
  category: "core",
  core: true,
  migrations: [], // core tables are migrated by the kernel itself (module id "core")
  permissions: [
    { id: "requirements.read", description: "View frameworks, requirements and the SoA" },
    { id: "requirements.write", description: "Edit requirement status, owners and links" },
    { id: "requirements.approve", description: "Approve requirements and bulk-edit depth" },
    { id: "documents.read", description: "View documents and external references" },
    { id: "documents.write", description: "Create and edit document references" },
    { id: "tasks.read", description: "View tasks" },
    { id: "tasks.write", description: "Create and edit tasks" },
    { id: "admin.modules", description: "Enable/disable modules" },
    { id: "admin.users", description: "Manage users and roles" },
    { id: "admin.frameworks", description: "Import framework packs" },
    { id: "admin.org", description: "Edit organisation, scope, branding and mail server" },
    { id: "admin.audit", description: "View and verify the audit trail" },
    { id: "admin.connectors", description: "Configure QMS/DMS connectors" },
    { id: "admin.backup", description: "Export / import data" },
  ],
  ops: [
    ...authOps,
    ...orgOps,
    ...brandingOps,
    ...mailOps,
    ...moduleOps,
    ...auditOps,
    ...taskOps,
    ...frameworkOps,
    ...linkOps,
    ...documentOps,
    ...dashboardOps,
    ...searchOps,
    ...backupOps,
    defineOp({
      name: "ops.list",
      method: "GET",
      path: "/ops",
      permission: null,
      input: z.object({}),
      async handler(ctx) {
        return [...ctx.kernel.ops.values()].map((o) => ({
          name: o.name,
          method: o.method,
          path: o.path,
          module: o.module,
        }));
      },
    }),
  ],
};

export { coreMigrations };

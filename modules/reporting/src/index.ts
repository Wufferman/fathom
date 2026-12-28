import type { ModuleManifest } from "@fathom/core";

/** Enables report exports in the UI: SoA (XLSX/CSV/PDF), risk report, management review pack. */
export const reportingModule: ModuleManifest = {
  id: "reporting",
  version: "0.1.0",
  displayName: "Reporting",
  description:
    "Exports: Statement of Applicability (XLSX/CSV/print-PDF), risk register report and management review pack.",
  category: "governance",
  defaultEnabled: true,
  migrations: [],
  permissions: [{ id: "reporting.read", description: "Export reports" }],
};
export default reportingModule;

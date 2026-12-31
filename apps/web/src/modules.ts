import type { EntityDef } from "@fathom/core";
import type { ModuleUi } from "@fathom/module-sdk";
import { OPTIONAL_MODULES } from "@fathom/registry";
import assetsUi from "@fathom/module-assets/ui";
import risksUi from "@fathom/module-risks/ui";
import controlsUi from "@fathom/module-controls/ui";
import policiesUi from "@fathom/module-policies/ui";
import evidenceUi from "@fathom/module-evidence/ui";
import incidentsUi from "@fathom/module-incidents/ui";
import suppliersUi from "@fathom/module-suppliers/ui";
import auditsUi from "@fathom/module-audits/ui";
import capaUi from "@fathom/module-capa/ui";
import managementReviewUi from "@fathom/module-management-review/ui";
import objectivesUi from "@fathom/module-objectives/ui";
import trainingUi from "@fathom/module-training/ui";
import reportingUi from "@fathom/module-reporting/ui";
import integrationsUi from "@fathom/module-integrations/ui";
import frameworkMappingUi from "@fathom/module-framework-mapping/ui";
import vulnerabilitiesUi from "@fathom/module-vulnerabilities/ui";
import phishingUi from "@fathom/module-phishing/ui";

export const MODULE_UIS: ModuleUi[] = [
  risksUi,
  assetsUi,
  controlsUi,
  policiesUi,
  evidenceUi,
  incidentsUi,
  suppliersUi,
  auditsUi,
  capaUi,
  managementReviewUi,
  objectivesUi,
  trainingUi,
  reportingUi,
  integrationsUi,
  frameworkMappingUi,
  vulnerabilitiesUi,
  phishingUi,
];

/** Entity definitions by type, taken from the module manifests (shared with the server). */
export const ENTITY_DEFS: Map<string, { def: EntityDef; moduleId: string }> = new Map(
  OPTIONAL_MODULES.flatMap((m) =>
    ((m as { entities?: EntityDef[] }).entities ?? []).map(
      (d) => [d.type, { def: d, moduleId: m.id }] as const,
    ),
  ),
);

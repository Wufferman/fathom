import type { EntityDef } from "@kestrel/core";
import type { ModuleUi } from "@kestrel/module-sdk";
import { OPTIONAL_MODULES } from "@kestrel/registry";
import assetsUi from "@kestrel/module-assets/ui";
import risksUi from "@kestrel/module-risks/ui";
import controlsUi from "@kestrel/module-controls/ui";
import policiesUi from "@kestrel/module-policies/ui";
import evidenceUi from "@kestrel/module-evidence/ui";
import incidentsUi from "@kestrel/module-incidents/ui";
import suppliersUi from "@kestrel/module-suppliers/ui";
import auditsUi from "@kestrel/module-audits/ui";
import capaUi from "@kestrel/module-capa/ui";
import managementReviewUi from "@kestrel/module-management-review/ui";
import objectivesUi from "@kestrel/module-objectives/ui";
import trainingUi from "@kestrel/module-training/ui";
import reportingUi from "@kestrel/module-reporting/ui";
import integrationsUi from "@kestrel/module-integrations/ui";
import frameworkMappingUi from "@kestrel/module-framework-mapping/ui";
import vulnerabilitiesUi from "@kestrel/module-vulnerabilities/ui";

export const MODULE_UIS: ModuleUi[] = [assetsUi, risksUi, controlsUi, policiesUi, evidenceUi, incidentsUi, suppliersUi, auditsUi, capaUi, managementReviewUi, objectivesUi, trainingUi, reportingUi, integrationsUi, frameworkMappingUi, vulnerabilitiesUi];

/** Entity definitions by type, taken from the module manifests (shared with the server). */
export const ENTITY_DEFS: Map<string, { def: EntityDef; moduleId: string }> = new Map(
  OPTIONAL_MODULES.flatMap((m) => ((m as { entities?: EntityDef[] }).entities ?? []).map((d) => [d.type, { def: d, moduleId: m.id }] as const)),
);

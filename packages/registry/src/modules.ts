import {
  coreApiModule,
  Kernel,
  type ConnectorHub,
  type MigrationRunner,
  type ModuleManifest,
  type PasswordHasher,
  type Store,
} from "@fathom/core";
import { resolveOrder } from "@fathom/module-sdk";
import assets from "@fathom/module-assets";
import risks from "@fathom/module-risks";
import controls from "@fathom/module-controls";
import policies from "@fathom/module-policies";
import evidence from "@fathom/module-evidence";
import incidents from "@fathom/module-incidents";
import suppliers from "@fathom/module-suppliers";
import audits from "@fathom/module-audits";
import capa from "@fathom/module-capa";
import managementReview from "@fathom/module-management-review";
import objectives from "@fathom/module-objectives";
import training from "@fathom/module-training";
import reporting from "@fathom/module-reporting";
import integrations from "@fathom/module-integrations";
import frameworkMapping from "@fathom/module-framework-mapping";
import vulnerabilities from "@fathom/module-vulnerabilities";
import phishing from "@fathom/module-phishing";
import { setupModule } from "./setup-module.js";

export const OPTIONAL_MODULES: ModuleManifest[] = [
  assets,
  risks,
  controls,
  policies,
  evidence,
  incidents,
  suppliers,
  audits,
  capa,
  managementReview,
  objectives,
  training,
  reporting,
  integrations,
  frameworkMapping,
  vulnerabilities,
  phishing,
];

export const ALL_MODULES: ModuleManifest[] = resolveOrder([coreApiModule, setupModule, ...OPTIONAL_MODULES]);

export interface CreateKernelOptions {
  store: Store;
  migrator: MigrationRunner;
  runtime: "server" | "local";
  passwordHasher?: PasswordHasher;
  connectors?: ConnectorHub;
  services?: Record<string, unknown>;
  initialEnabled?: string[];
  modules?: ModuleManifest[];
}

export async function createIsmsKernel(o: CreateKernelOptions): Promise<Kernel> {
  const k = new Kernel({ ...o, modules: o.modules ?? ALL_MODULES });
  await k.init();
  return k;
}

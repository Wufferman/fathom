import { coreApiModule, Kernel, type ConnectorHub, type MigrationRunner, type ModuleManifest, type PasswordHasher, type Store } from "@kestrel/core";
import { resolveOrder } from "@kestrel/module-sdk";
import assets from "@kestrel/module-assets";
import risks from "@kestrel/module-risks";
import controls from "@kestrel/module-controls";
import policies from "@kestrel/module-policies";
import evidence from "@kestrel/module-evidence";
import incidents from "@kestrel/module-incidents";
import suppliers from "@kestrel/module-suppliers";
import audits from "@kestrel/module-audits";
import capa from "@kestrel/module-capa";
import managementReview from "@kestrel/module-management-review";
import objectives from "@kestrel/module-objectives";
import training from "@kestrel/module-training";
import reporting from "@kestrel/module-reporting";
import integrations from "@kestrel/module-integrations";
import frameworkMapping from "@kestrel/module-framework-mapping";
import vulnerabilities from "@kestrel/module-vulnerabilities";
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

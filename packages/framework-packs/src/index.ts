import type { FrameworkPack, MappingPack } from "@fathom/core";
import { iso27001 } from "./iso27001.js";
import {
  iec81001,
  iso13485,
  iso27001ToCsf,
  iso27001ToIec81001,
  iso27001ToIso13485,
  iso27001ToNis2,
  nis2,
  nistCsf2,
} from "./others.js";

export { iso27001 } from "./iso27001.js";
export * from "./others.js";
export * from "./templates.js";

export const FRAMEWORK_PACKS: FrameworkPack[] = [iso27001, nis2, iec81001, iso13485, nistCsf2];
export const MAPPING_PACKS: MappingPack[] = [
  iso27001ToIso13485,
  iso27001ToNis2,
  iso27001ToIec81001,
  iso27001ToCsf,
];
export const ALL_PACKS: (FrameworkPack | MappingPack)[] = [...FRAMEWORK_PACKS, ...MAPPING_PACKS];
export const packByUrn = (urn: string) => ALL_PACKS.find((p) => p.urn === urn);

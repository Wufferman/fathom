/** Starter templates offered by the setup wizard. */
export interface StarterTemplate {
  id: string;
  name: string;
  description: string;
  frameworks: string[];
  mappings: string[];
  modules: string[];
  defaultDepth: 1 | 2 | 3;
  /** Depth rules applied after import: ref-ids (node subtree) or tags. */
  depthRules: { tag?: string; nodeRef?: string; framework?: string; depth: 1 | 2 | 3 }[];
}

const I = "urn:fathom:iso27001:2022";

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: "iso27001-lean",
    name: "ISO 27001 lean (≤ 50 staff)",
    description: "Clauses 4–10 at Manage, Annex A at Track. Risks, assets, policies and evidence.",
    frameworks: [I],
    mappings: [],
    modules: ["assets", "risks", "controls", "policies", "evidence"],
    defaultDepth: 1,
    depthRules: [{ nodeRef: "Clauses", framework: I, depth: 2 }],
  },
  {
    id: "iso27001-meddev",
    name: "ISO 27001 + medical device",
    description:
      "Adds the IEC 81001-5-1 outline and ISO 13485 crosswalk; secure development controls at Assure.",
    frameworks: [I, "urn:fathom:iec81001-5-1:2021", "urn:fathom:iso13485:2016"],
    mappings: ["urn:fathom:mapping:iso27001-iso13485", "urn:fathom:mapping:iso27001-iec81001"],
    modules: [
      "assets",
      "risks",
      "controls",
      "policies",
      "evidence",
      "audits",
      "capa",
      "management-review",
      "suppliers",
      "incidents",
      "framework-mapping",
      "integrations",
      "vulnerabilities",
    ],
    defaultDepth: 2,
    depthRules: [
      { nodeRef: "A.8.25", framework: I, depth: 3 },
      { nodeRef: "A.8.26", framework: I, depth: 3 },
      { nodeRef: "A.8.28", framework: I, depth: 3 },
      { nodeRef: "A.8.29", framework: I, depth: 3 },
      { nodeRef: "A.5.23", framework: I, depth: 3 },
    ],
  },
  {
    id: "nis2-essentials",
    name: "NIS2 essentials",
    description: "NIS2 outline with ISO 27001 as the control backbone; incidents and suppliers enabled.",
    frameworks: [I, "urn:fathom:nis2:2022"],
    mappings: ["urn:fathom:mapping:iso27001-nis2"],
    modules: [
      "assets",
      "risks",
      "controls",
      "policies",
      "incidents",
      "suppliers",
      "framework-mapping",
      "vulnerabilities",
    ],
    defaultDepth: 1,
    depthRules: [{ framework: "urn:fathom:nis2:2022", depth: 2 }],
  },
  {
    id: "custom",
    name: "Custom",
    description: "Pick frameworks and modules yourself.",
    frameworks: [I],
    mappings: [],
    modules: [],
    defaultDepth: 1,
    depthRules: [],
  },
];

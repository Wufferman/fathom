import type { FrameworkPack, PackNode } from "@fathom/core";

/**
 * ISO/IEC 27001:2022 (+ Amd 1:2024) — STRUCTURE ONLY.
 * Identifiers and hierarchy follow the standard; every title is a short paraphrase written for this
 * project (≤ 8 words). No text from the standard is reproduced. Attribute tags follow the five
 * ISO/IEC 27002:2022 attribute groups and are indicative — verify against your licensed copy.
 */
const P = "type:preventive",
  D = "type:detective",
  C = "type:corrective";
const ID = "concept:identify",
  PR = "concept:protect",
  DE = "concept:detect",
  RS = "concept:respond",
  RC = "concept:recover";

type Row = [ref: string, title: string, tags: string[]];

const clause = (refId: string, title: string, children?: PackNode[], tags: string[] = []): PackNode =>
  children
    ? { refId, title, kind: "section", assessable: false, children, tags }
    : { refId, title, kind: "clause", assessable: true, tags };

const clauses: PackNode[] = [
  clause("4", "Organisational context", [
    clause("4.1", "Internal and external issues, incl. climate", undefined, ["amd:2024"]),
    clause("4.2", "Interested parties and their needs", undefined, ["amd:2024"]),
    clause("4.3", "Defining the ISMS scope"),
    clause("4.4", "Establishing and running the ISMS"),
  ]),
  clause("5", "Leadership", [
    clause("5.1", "Top management commitment"),
    clause("5.2", "Information security policy"),
    clause("5.3", "Roles, responsibilities and authorities"),
  ]),
  clause("6", "Planning", [
    clause("6.1", "Addressing risks and opportunities", [
      clause("6.1.1", "Planning actions on risks and opportunities"),
      clause("6.1.2", "Defined risk assessment process"),
      clause("6.1.3", "Risk treatment and Statement of Applicability"),
    ]),
    clause("6.2", "Security objectives and plans to reach them"),
    clause("6.3", "Planning changes to the ISMS"),
  ]),
  clause("7", "Support", [
    clause("7.1", "Providing resources"),
    clause("7.2", "Competence of personnel"),
    clause("7.3", "Awareness of personnel"),
    clause("7.4", "Internal and external communication"),
    clause("7.5", "Documented information", [
      clause("7.5.1", "Required documented information"),
      clause("7.5.2", "Creating and updating documents"),
      clause("7.5.3", "Controlling documented information"),
    ]),
  ]),
  clause("8", "Operation", [
    clause("8.1", "Operational planning and control"),
    clause("8.2", "Carrying out risk assessments"),
    clause("8.3", "Carrying out risk treatment"),
  ]),
  clause("9", "Performance evaluation", [
    clause("9.1", "Monitoring, measuring, analysing, evaluating"),
    clause("9.2", "Internal audit", [
      clause("9.2.1", "Conducting internal audits"),
      clause("9.2.2", "Internal audit programme"),
    ]),
    clause("9.3", "Management review", [
      clause("9.3.1", "Holding management reviews"),
      clause("9.3.2", "Review inputs"),
      clause("9.3.3", "Review outcomes"),
    ]),
  ]),
  clause("10", "Improvement", [
    clause("10.1", "Continual improvement"),
    clause("10.2", "Nonconformities and corrective actions"),
  ]),
];

const org: Row[] = [
  ["5.1", "Security policy set", [P, ID]],
  ["5.2", "Security roles and responsibilities", [P, ID]],
  ["5.3", "Separating conflicting duties", [P, PR]],
  ["5.4", "Managers enforce security expectations", [P, ID]],
  ["5.5", "Liaison with authorities", [P, C, ID, PR, RS, RC]],
  ["5.6", "Liaison with special interest groups", [P, C, PR, RS, RC]],
  ["5.7", "Threat intelligence", [P, D, C, ID, DE, RS]],
  ["5.8", "Security within project management", [P, ID, PR]],
  ["5.9", "Inventory of information and assets", [P, ID]],
  ["5.10", "Acceptable use of assets", [P, PR]],
  ["5.11", "Returning assets", [P, PR]],
  ["5.12", "Classifying information", [P, ID]],
  ["5.13", "Labelling information", [P, PR]],
  ["5.14", "Transferring information securely", [P, PR]],
  ["5.15", "Access control rules", [P, PR]],
  ["5.16", "Managing identities", [P, PR]],
  ["5.17", "Handling authentication secrets", [P, PR]],
  ["5.18", "Granting and revoking access rights", [P, PR]],
  ["5.19", "Security in supplier relationships", [P, ID]],
  ["5.20", "Security clauses in supplier agreements", [P, ID]],
  ["5.21", "ICT supply chain security", [P, ID]],
  ["5.22", "Monitoring and changing supplier services", [P, ID]],
  ["5.23", "Security of cloud service use", [P, PR]],
  ["5.24", "Preparing for incident management", [C, RS, RC]],
  ["5.25", "Assessing security events", [D, DE, RS]],
  ["5.26", "Responding to incidents", [C, RS, RC]],
  ["5.27", "Learning from incidents", [P, ID, PR]],
  ["5.28", "Collecting evidence", [C, DE, RS]],
  ["5.29", "Security during disruption", [P, C, PR, RS]],
  ["5.30", "ICT readiness for continuity", [C, RS]],
  ["5.31", "Legal, regulatory and contractual obligations", [P, ID]],
  ["5.32", "Intellectual property", [P, ID]],
  ["5.33", "Protecting records", [P, ID, PR]],
  ["5.34", "Privacy and personal data protection", [P, ID, PR]],
  ["5.35", "Independent security review", [P, C, ID, PR]],
  ["5.36", "Compliance with security policies", [P, ID, PR]],
  ["5.37", "Documented operating procedures", [P, C, PR, RC]],
];
const people: Row[] = [
  ["6.1", "Background screening", [P, PR]],
  ["6.2", "Employment terms covering security", [P, PR]],
  ["6.3", "Security awareness and training", [P, PR]],
  ["6.4", "Disciplinary process", [P, C, PR, RS]],
  ["6.5", "Duties after leaving or role change", [P, PR]],
  ["6.6", "Confidentiality agreements", [P, PR]],
  ["6.7", "Working remotely", [P, PR]],
  ["6.8", "Reporting security events", [D, DE]],
];
const physical: Row[] = [
  ["7.1", "Physical security perimeters", [P, PR]],
  ["7.2", "Physical entry controls", [P, PR]],
  ["7.3", "Securing offices and facilities", [P, PR]],
  ["7.4", "Monitoring physical security", [P, D, PR, DE]],
  ["7.5", "Physical and environmental threat protection", [P, PR]],
  ["7.6", "Working in secure areas", [P, PR]],
  ["7.7", "Clear desk and screen", [P, PR]],
  ["7.8", "Siting and protecting equipment", [P, PR]],
  ["7.9", "Assets off premises", [P, PR]],
  ["7.10", "Storage media handling", [P, PR]],
  ["7.11", "Supporting utilities", [P, D, PR, DE]],
  ["7.12", "Cabling protection", [P, PR]],
  ["7.13", "Maintaining equipment", [P, PR]],
  ["7.14", "Secure disposal or reuse of equipment", [P, PR]],
];
const tech: Row[] = [
  ["8.1", "User endpoint devices", [P, PR]],
  ["8.2", "Privileged access", [P, PR]],
  ["8.3", "Restricting information access", [P, PR]],
  ["8.4", "Source code access", [P, PR]],
  ["8.5", "Secure authentication", [P, PR]],
  ["8.6", "Capacity management", [P, D, ID, PR, DE]],
  ["8.7", "Malware protection", [P, D, C, PR, DE]],
  ["8.8", "Technical vulnerability management", [P, ID, PR]],
  ["8.9", "Configuration management", [P, PR]],
  ["8.10", "Deleting information", [P, PR]],
  ["8.11", "Masking data", [P, PR]],
  ["8.12", "Preventing data leakage", [P, D, PR, DE]],
  ["8.13", "Backups", [C, RC]],
  ["8.14", "Redundant processing facilities", [P, PR]],
  ["8.15", "Logging", [D, DE]],
  ["8.16", "Monitoring for anomalies", [D, C, DE, RS]],
  ["8.17", "Clock synchronisation", [D, PR, DE]],
  ["8.18", "Privileged utility programs", [P, PR]],
  ["8.19", "Installing software on production systems", [P, PR]],
  ["8.20", "Network security", [P, D, PR, DE]],
  ["8.21", "Security of network services", [P, PR]],
  ["8.22", "Network segregation", [P, PR]],
  ["8.23", "Web filtering", [P, PR]],
  ["8.24", "Use of cryptography", [P, PR]],
  ["8.25", "Secure development lifecycle", [P, PR]],
  ["8.26", "Application security requirements", [P, PR]],
  ["8.27", "Secure architecture and engineering", [P, PR]],
  ["8.28", "Secure coding", [P, PR]],
  ["8.29", "Security testing before acceptance", [P, ID]],
  ["8.30", "Outsourced development", [P, D, ID, PR, DE]],
  ["8.31", "Separating dev, test and production", [P, PR]],
  ["8.32", "Change management", [P, PR]],
  ["8.33", "Test data", [P, PR]],
  ["8.34", "Protecting systems during audit tests", [P, PR]],
];

const theme = (refId: string, title: string, t: string, rows: Row[]): PackNode => ({
  refId,
  title,
  kind: "section",
  assessable: false,
  tags: [`theme:${t}`],
  children: rows.map(([ref, title, tags]) => ({
    refId: `A.${ref}`,
    title,
    kind: "control",
    assessable: true,
    tags: [`theme:${t}`, ...tags, "property:confidentiality", "property:integrity", "property:availability"],
  })),
});

export const iso27001: FrameworkPack = {
  type: "framework",
  urn: "urn:fathom:iso27001:2022",
  refId: "ISO/IEC 27001:2022",
  name: "ISO/IEC 27001:2022",
  version: "2022 + Amd 1:2024",
  packVersion: "1.1.0",
  provider: "ISO/IEC",
  copyright:
    "Structure only. Full text available from the publisher (iso.org / iec.ch). Titles are paraphrases written for Fathom.",
  license: "Apache-2.0 (pack metadata only)",
  contentPolicy: "structure-only",
  description:
    "Information security management system requirements (clauses 4–10) and Annex A reference controls.",
  nodes: [
    {
      refId: "Clauses",
      title: "ISMS requirements (clauses 4–10)",
      kind: "section",
      assessable: false,
      tags: ["mandatory"],
      children: clauses,
    },
    {
      refId: "Annex A",
      title: "Annex A reference controls",
      kind: "section",
      assessable: false,
      children: [
        theme("A.5", "Organisational controls", "organizational", org),
        theme("A.6", "People controls", "people", people),
        theme("A.7", "Physical controls", "physical", physical),
        theme("A.8", "Technological controls", "technological", tech),
      ],
    },
  ],
  checklist: [
    { key: "iso27001:scope", clause: "4.3", title: "ISMS scope", suggestedDocType: "record" },
    {
      key: "iso27001:policy",
      clause: "5.2",
      title: "Information security policy",
      suggestedDocType: "policy",
    },
    {
      key: "iso27001:risk-assessment-process",
      clause: "6.1.2",
      title: "Risk assessment process",
      suggestedDocType: "procedure",
    },
    {
      key: "iso27001:risk-treatment-process",
      clause: "6.1.3",
      title: "Risk treatment process",
      suggestedDocType: "procedure",
    },
    {
      key: "iso27001:soa",
      clause: "6.1.3 d",
      title: "Statement of Applicability",
      suggestedDocType: "record",
    },
    {
      key: "iso27001:risk-treatment-plan",
      clause: "6.1.3 e",
      title: "Risk treatment plan",
      suggestedDocType: "plan",
    },
    {
      key: "iso27001:objectives",
      clause: "6.2",
      title: "Information security objectives",
      suggestedDocType: "record",
    },
    {
      key: "iso27001:competence",
      clause: "7.2",
      title: "Evidence of competence",
      suggestedDocType: "record",
    },
    {
      key: "iso27001:org-determined",
      clause: "7.5.1 b",
      title: "Documents the organisation deems necessary",
      suggestedDocType: "other",
    },
    {
      key: "iso27001:operational-planning",
      clause: "8.1",
      title: "Operational planning and control records",
      suggestedDocType: "record",
    },
    {
      key: "iso27001:risk-assessment-results",
      clause: "8.2",
      title: "Risk assessment results",
      suggestedDocType: "report",
    },
    {
      key: "iso27001:risk-treatment-results",
      clause: "8.3",
      title: "Risk treatment results",
      suggestedDocType: "report",
    },
    {
      key: "iso27001:monitoring",
      clause: "9.1",
      title: "Monitoring and measurement results",
      suggestedDocType: "report",
    },
    {
      key: "iso27001:audit-programme",
      clause: "9.2",
      title: "Audit programme and audit results",
      suggestedDocType: "report",
    },
    {
      key: "iso27001:management-review",
      clause: "9.3",
      title: "Management review results",
      suggestedDocType: "report",
    },
    {
      key: "iso27001:nonconformities",
      clause: "10.2",
      title: "Nonconformities and corrective actions",
      suggestedDocType: "record",
    },
  ],
  translations: {
    da: {
      name: "ISO/IEC 27001:2022",
      titles: {
        "4": "Organisationens kontekst",
        "5": "Lederskab",
        "6": "Planlægning",
        "7": "Støtte",
        "8": "Drift",
        "9": "Evaluering af præstation",
        "10": "Forbedring",
        "A.5": "Organisatoriske kontroller",
        "A.6": "Personrelaterede kontroller",
        "A.7": "Fysiske kontroller",
        "A.8": "Teknologiske kontroller",
      },
    },
  },
};

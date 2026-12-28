import type { FrameworkPack, MappingPack, PackNode } from "@fathom/core";

const ctl = (refId: string, title: string, tags: string[] = []): PackNode => ({
  refId,
  title,
  kind: "control",
  assessable: true,
  tags,
});
const sec = (refId: string, title: string, children: PackNode[], tags: string[] = []): PackNode => ({
  refId,
  title,
  kind: "section",
  assessable: false,
  children,
  tags,
});

/** NIST CSF 2.0 — US Government work (public domain). Functions and categories. */
export const nistCsf2: FrameworkPack = {
  type: "framework",
  urn: "urn:fathom:nist-csf:2.0",
  refId: "NIST CSF 2.0",
  name: "NIST Cybersecurity Framework 2.0",
  version: "2.0",
  packVersion: "1.0.0",
  provider: "NIST",
  copyright:
    "NIST CSF 2.0 is a work of the U.S. Government and is not subject to copyright protection in the United States.",
  license: "Public domain (US Government work)",
  contentPolicy: "full-text",
  description: "CSF 2.0 Core: 6 functions, 22 categories.",
  nodes: [
    sec("GV", "Govern", [
      ctl("GV.OC", "Organizational Context", ["concept:identify"]),
      ctl("GV.RM", "Risk Management Strategy", ["concept:identify"]),
      ctl("GV.RR", "Roles, Responsibilities, and Authorities", ["concept:identify"]),
      ctl("GV.PO", "Policy", ["concept:identify"]),
      ctl("GV.OV", "Oversight", ["concept:identify"]),
      ctl("GV.SC", "Cybersecurity Supply Chain Risk Management", ["concept:identify"]),
    ]),
    sec("ID", "Identify", [
      ctl("ID.AM", "Asset Management", ["concept:identify"]),
      ctl("ID.RA", "Risk Assessment", ["concept:identify"]),
      ctl("ID.IM", "Improvement", ["concept:identify"]),
    ]),
    sec("PR", "Protect", [
      ctl("PR.AA", "Identity Management, Authentication, and Access Control", ["concept:protect"]),
      ctl("PR.AT", "Awareness and Training", ["concept:protect"]),
      ctl("PR.DS", "Data Security", ["concept:protect"]),
      ctl("PR.PS", "Platform Security", ["concept:protect"]),
      ctl("PR.IR", "Technology Infrastructure Resilience", ["concept:protect"]),
    ]),
    sec("DE", "Detect", [
      ctl("DE.CM", "Continuous Monitoring", ["concept:detect"]),
      ctl("DE.AE", "Adverse Event Analysis", ["concept:detect"]),
    ]),
    sec("RS", "Respond", [
      ctl("RS.MA", "Incident Management", ["concept:respond"]),
      ctl("RS.AN", "Incident Analysis", ["concept:respond"]),
      ctl("RS.CO", "Incident Response Reporting and Communication", ["concept:respond"]),
      ctl("RS.MI", "Incident Mitigation", ["concept:respond"]),
    ]),
    sec("RC", "Recover", [
      ctl("RC.RP", "Incident Recovery Plan Execution", ["concept:recover"]),
      ctl("RC.CO", "Incident Recovery Communication", ["concept:recover"]),
    ]),
  ],
};

/** NIS2 Directive (EU) 2022/2555 — outline of the main obligations, paraphrased. */
export const nis2: FrameworkPack = {
  type: "framework",
  urn: "urn:fathom:nis2:2022",
  refId: "NIS2",
  name: "NIS2 Directive (EU) 2022/2555 — outline",
  version: "2022/2555",
  packVersion: "1.0.0",
  provider: "European Union",
  copyright:
    "Based on Directive (EU) 2022/2555. EU legal texts may be reused (Commission Decision 2011/833/EU). Titles paraphrased; national transposition may add requirements.",
  license: "Reuse permitted with attribution",
  contentPolicy: "structure-only",
  description:
    "Governance, cybersecurity risk-management measures (Art. 21) and reporting obligations (Art. 23).",
  nodes: [
    sec("Art.20", "Governance", [
      {
        refId: "Art.20(1)",
        title: "Management bodies approve and oversee measures",
        kind: "clause",
        assessable: true,
      },
      {
        refId: "Art.20(2)",
        title: "Management body cybersecurity training",
        kind: "clause",
        assessable: true,
      },
    ]),
    sec("Art.21", "Cybersecurity risk-management measures", [
      ctl("Art.21(2)(a)", "Risk analysis and security policies"),
      ctl("Art.21(2)(b)", "Incident handling"),
      ctl("Art.21(2)(c)", "Continuity, backups, disaster recovery, crisis management"),
      ctl("Art.21(2)(d)", "Supply chain security"),
      ctl("Art.21(2)(e)", "Secure acquisition, development and vulnerability handling"),
      ctl("Art.21(2)(f)", "Assessing effectiveness of measures"),
      ctl("Art.21(2)(g)", "Cyber hygiene and training"),
      ctl("Art.21(2)(h)", "Cryptography and encryption"),
      ctl("Art.21(2)(i)", "HR security, access control, asset management"),
      ctl("Art.21(2)(j)", "MFA and secured communications"),
    ]),
    sec("Art.23", "Reporting obligations", [
      ctl("Art.23(4)(a)", "Early warning within 24 hours"),
      ctl("Art.23(4)(b)", "Incident notification within 72 hours"),
      ctl("Art.23(4)(d)", "Final report within one month"),
    ]),
  ],
};

/** IEC 81001-5-1:2021 — outline only (clause level, paraphrased). */
export const iec81001: FrameworkPack = {
  type: "framework",
  urn: "urn:fathom:iec81001-5-1:2021",
  refId: "IEC 81001-5-1",
  name: "IEC 81001-5-1:2021 — outline",
  version: "2021",
  packVersion: "1.0.0",
  provider: "IEC",
  copyright:
    "Structure only. Full text available from the publisher (iec.ch). Verify clause references against your licensed copy.",
  license: "Apache-2.0 (pack metadata only)",
  contentPolicy: "structure-only",
  description: "Security activities in the health software product lifecycle.",
  nodes: [
    sec("4", "General requirements", [
      ctl("4.1", "Quality management for security"),
      ctl("4.2", "Security risk management framework"),
    ]),
    sec("5", "Software development process", [
      ctl("5.1", "Security in development planning"),
      ctl("5.2", "Security requirements analysis"),
      ctl("5.3", "Secure architectural design"),
      ctl("5.4", "Secure detailed design"),
      ctl("5.5", "Secure implementation and unit verification"),
      ctl("5.6", "Security in integration testing"),
      ctl("5.7", "Security testing of the system"),
      ctl("5.8", "Secure release"),
    ]),
    sec("6", "Software maintenance", [
      ctl("6.1", "Security in maintenance planning"),
      ctl("6.2", "Security updates and patches"),
    ]),
    sec("7", "Security risk management", [ctl("7.1", "Security risk management process")]),
    sec("8", "Configuration management", [ctl("8.1", "Security-relevant configuration management")]),
    sec("9", "Problem resolution", [ctl("9.1", "Vulnerability and problem handling")]),
  ],
};

/** ISO 13485:2016 — outline of the QMS processes shared with an ISMS (structure only). */
export const iso13485: FrameworkPack = {
  type: "framework",
  urn: "urn:fathom:iso13485:2016",
  refId: "ISO 13485:2016",
  name: "ISO 13485:2016 — shared QMS processes",
  version: "2016",
  packVersion: "1.0.0",
  provider: "ISO",
  copyright: "Structure only. Full text available from the publisher (iso.org).",
  license: "Apache-2.0 (pack metadata only)",
  contentPolicy: "structure-only",
  description:
    "Only the QMS processes an ISMS typically docks into: documents, records, review, audit, CAPA, suppliers.",
  nodes: [
    sec("4", "Quality management system", [
      ctl("4.1", "General QMS requirements"),
      ctl("4.2.4", "Controlling documents"),
      ctl("4.2.5", "Controlling records"),
    ]),
    sec("5", "Management responsibility", [ctl("5.6", "Management review")]),
    sec("6", "Resource management", [ctl("6.2", "Human resources and competence")]),
    sec("7", "Product realisation", [
      ctl("7.3.9", "Controlling design changes"),
      ctl("7.4", "Purchasing and supplier control"),
    ]),
    sec("8", "Measurement and improvement", [
      ctl("8.2.4", "Internal audit"),
      ctl("8.5.2", "Corrective action"),
      ctl("8.5.3", "Preventive action"),
    ]),
  ],
};

const I = "urn:fathom:iso27001:2022";

export const iso27001ToIso13485: MappingPack = {
  type: "mapping",
  urn: "urn:fathom:mapping:iso27001-iso13485",
  name: "ISO 27001 ↔ ISO 13485 shared processes",
  packVersion: "1.0.0",
  source: I,
  target: "urn:fathom:iso13485:2016",
  entries: [
    {
      source: "7.5.3",
      target: "4.2.4",
      relationship: "intersect",
      note: "Single document-control process in the QMS",
    },
    { source: "7.5.3", target: "4.2.5", relationship: "intersect", note: "Records control" },
    { source: "A.5.33", target: "4.2.5", relationship: "intersect" },
    {
      source: "9.3.1",
      target: "5.6",
      relationship: "intersect",
      note: "Combined management review possible",
    },
    { source: "7.2", target: "6.2", relationship: "intersect" },
    { source: "9.2.1", target: "8.2.4", relationship: "intersect", note: "Shared audit programme" },
    { source: "9.2.2", target: "8.2.4", relationship: "intersect" },
    {
      source: "10.2",
      target: "8.5.2",
      relationship: "intersect",
      note: "Use the QMS CAPA process (external mode)",
    },
    { source: "A.5.19", target: "7.4", relationship: "intersect" },
    { source: "A.5.22", target: "7.4", relationship: "intersect" },
    { source: "A.8.32", target: "7.3.9", relationship: "intersect" },
  ],
};

export const iso27001ToNis2: MappingPack = {
  type: "mapping",
  urn: "urn:fathom:mapping:iso27001-nis2",
  name: "ISO 27001 ↔ NIS2 Art. 21",
  packVersion: "1.0.0",
  source: I,
  target: "urn:fathom:nis2:2022",
  entries: [
    { source: "5.1", target: "Art.20(1)", relationship: "intersect" },
    { source: "6.1.2", target: "Art.21(2)(a)", relationship: "intersect" },
    { source: "A.5.1", target: "Art.21(2)(a)", relationship: "intersect" },
    { source: "A.5.24", target: "Art.21(2)(b)", relationship: "intersect" },
    { source: "A.5.26", target: "Art.21(2)(b)", relationship: "intersect" },
    { source: "A.5.25", target: "Art.23(4)(a)", relationship: "related" },
    { source: "A.5.29", target: "Art.21(2)(c)", relationship: "intersect" },
    { source: "A.5.30", target: "Art.21(2)(c)", relationship: "intersect" },
    { source: "A.8.13", target: "Art.21(2)(c)", relationship: "intersect" },
    { source: "A.5.19", target: "Art.21(2)(d)", relationship: "intersect" },
    { source: "A.5.21", target: "Art.21(2)(d)", relationship: "intersect" },
    { source: "A.8.8", target: "Art.21(2)(e)", relationship: "intersect" },
    { source: "A.8.25", target: "Art.21(2)(e)", relationship: "intersect" },
    { source: "9.1", target: "Art.21(2)(f)", relationship: "intersect" },
    { source: "A.6.3", target: "Art.21(2)(g)", relationship: "intersect" },
    { source: "A.8.24", target: "Art.21(2)(h)", relationship: "equal" },
    { source: "A.5.15", target: "Art.21(2)(i)", relationship: "intersect" },
    { source: "A.5.9", target: "Art.21(2)(i)", relationship: "intersect" },
    { source: "A.6.1", target: "Art.21(2)(i)", relationship: "intersect" },
    { source: "A.8.5", target: "Art.21(2)(j)", relationship: "intersect" },
  ],
};

export const iso27001ToIec81001: MappingPack = {
  type: "mapping",
  urn: "urn:fathom:mapping:iso27001-iec81001",
  name: "ISO 27001 ↔ IEC 81001-5-1",
  packVersion: "1.0.0",
  source: I,
  target: "urn:fathom:iec81001-5-1:2021",
  entries: [
    { source: "A.8.25", target: "5.1", relationship: "intersect" },
    { source: "A.8.26", target: "5.2", relationship: "intersect" },
    { source: "A.8.27", target: "5.3", relationship: "intersect" },
    { source: "A.8.28", target: "5.5", relationship: "intersect" },
    { source: "A.8.29", target: "5.7", relationship: "intersect" },
    { source: "A.8.8", target: "6.2", relationship: "intersect" },
    { source: "A.8.8", target: "9.1", relationship: "intersect" },
    { source: "A.8.9", target: "8.1", relationship: "intersect" },
    { source: "A.8.32", target: "8.1", relationship: "intersect" },
    { source: "6.1.2", target: "7.1", relationship: "intersect" },
  ],
};

export const iso27001ToCsf: MappingPack = {
  type: "mapping",
  urn: "urn:fathom:mapping:iso27001-csf2",
  name: "ISO 27001 ↔ NIST CSF 2.0 (indicative)",
  packVersion: "1.0.0",
  source: I,
  target: "urn:fathom:nist-csf:2.0",
  entries: [
    { source: "4.1", target: "GV.OC", relationship: "intersect" },
    { source: "6.1.2", target: "GV.RM", relationship: "intersect" },
    { source: "5.3", target: "GV.RR", relationship: "intersect" },
    { source: "A.5.1", target: "GV.PO", relationship: "intersect" },
    { source: "9.3.1", target: "GV.OV", relationship: "intersect" },
    { source: "A.5.21", target: "GV.SC", relationship: "intersect" },
    { source: "A.5.9", target: "ID.AM", relationship: "intersect" },
    { source: "8.2", target: "ID.RA", relationship: "intersect" },
    { source: "10.1", target: "ID.IM", relationship: "intersect" },
    { source: "A.5.15", target: "PR.AA", relationship: "intersect" },
    { source: "A.6.3", target: "PR.AT", relationship: "intersect" },
    { source: "A.8.24", target: "PR.DS", relationship: "intersect" },
    { source: "A.8.9", target: "PR.PS", relationship: "intersect" },
    { source: "A.8.14", target: "PR.IR", relationship: "intersect" },
    { source: "A.8.16", target: "DE.CM", relationship: "intersect" },
    { source: "A.5.25", target: "DE.AE", relationship: "intersect" },
    { source: "A.5.26", target: "RS.MA", relationship: "intersect" },
    { source: "A.5.28", target: "RS.AN", relationship: "intersect" },
    { source: "A.5.5", target: "RS.CO", relationship: "intersect" },
    { source: "A.5.29", target: "RC.RP", relationship: "intersect" },
  ],
};

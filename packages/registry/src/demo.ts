import { EXAMPLES } from "@fathom/module-phishing/examples";
import { DemoVulnFeed } from "@fathom/module-vulnerabilities/feeds";
import {
  newId,
  nowIso,
  type Actor,
  type FrameworkRow,
  type Kernel,
  type NodeRow,
  type PasswordHasher,
  type UserRow,
} from "@fathom/core";

/**
 * Demo data for the fictional "Demo Audiometrics ApS" (a small medical-device software company).
 * Used by the GitHub Pages demo, `--seed-demo` on the server and the e2e tests. Contains no standard text.
 */
export const DEMO_ADMIN_ID = "0190f000-0000-7000-8000-0000000000a1";
export const DEMO_PASSWORD = "demo-password-2026";

const DEMO_USERS = [
  {
    id: DEMO_ADMIN_ID,
    email: "mette@demo.example",
    display_name: "Mette Holm",
    roles: ["admin"],
    experience_mode: "standard",
  },
  {
    id: "0190f000-0000-7000-8000-0000000000a2",
    email: "lars@demo.example",
    display_name: "Lars Jensen",
    roles: ["isms_manager"],
    experience_mode: "expert",
  },
  {
    id: "0190f000-0000-7000-8000-0000000000a3",
    email: "sofie@demo.example",
    display_name: "Sofie Nielsen",
    roles: ["contributor"],
    experience_mode: "standard",
  },
  {
    id: "0190f000-0000-7000-8000-0000000000a4",
    email: "anders@demo.example",
    display_name: "Anders Berg",
    roles: ["auditor"],
    experience_mode: "standard",
  },
  {
    id: "0190f000-0000-7000-8000-0000000000a5",
    email: "camilla@demo.example",
    display_name: "Camilla Dahl",
    roles: ["contributor"],
    experience_mode: "simple",
  },
] as const;

const [METTE, LARS, SOFIE, ANDERS, CAMILLA] = DEMO_USERS.map((u) => u.id) as [
  string,
  string,
  string,
  string,
  string,
];

export const demoActor: Actor = {
  userId: DEMO_ADMIN_ID,
  displayName: "Mette Holm",
  roles: ["admin"],
  experienceMode: "standard",
};

/** Deterministic PRNG so the demo is identical on every reset. */
function rng(seed = 42) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const daysFromNow = (d: number) => new Date(Date.now() + d * 864e5).toISOString();

export async function seedDemo(k: Kernel, opts: { passwordHasher?: PasswordHasher } = {}): Promise<void> {
  const users = k.store.table<UserRow>("app_user");
  if ((await users.count()) === 0) {
    const hash = opts.passwordHasher ? await opts.passwordHasher.hash(DEMO_PASSWORD) : null;
    for (const u of DEMO_USERS)
      await users.insert({
        ...u,
        roles: [...u.roles],
        password_hash: hash,
        locale: "en",
        active: true,
        created_at: nowIso(),
        updated_at: nowIso(),
      } as UserRow);
  }
  const a = demoActor;
  const call = <O = Record<string, unknown>>(op: string, input: Record<string, unknown>) =>
    k.invoke<O>(op, input, a);
  const rand = rng();

  await call("setup.complete", {
    orgName: "Demo Audiometrics ApS",
    scopeStatement:
      "The ISMS covers development, release and cloud operation of the AudioFit hearing-test software (SaMD), customer support and the supporting IT at the Aarhus office. Manufacturing of hardware accessories is outsourced and out of scope.",
    companySize: "11-50",
    templateId: "iso27001-meddev",
    frameworks: [
      "urn:fathom:iso27001:2022",
      "urn:fathom:iec81001-5-1:2021",
      "urn:fathom:iso13485:2016",
      "urn:fathom:nis2:2022",
      "urn:fathom:nist-csf:2.0",
    ],
    modules: [
      "assets",
      "risks",
      "controls",
      "policies",
      "evidence",
      "incidents",
      "suppliers",
      "audits",
      "capa",
      "management-review",
      "objectives",
      "training",
      "reporting",
      "integrations",
      "framework-mapping",
      "vulnerabilities",
      "phishing",
    ],
    defaultDepth: 2,
    language: "en",
  });
  await call("org.update", {
    scopeBoundaries: {
      included: ["AudioFit cloud (AWS eu-north-1)", "Aarhus office", "Development and CI/CD"],
      excluded: ["Hardware accessory manufacturing (supplier)"],
      interfaces: ["Hospital IT integrations", "Distributor portals"],
    },
  });

  // --- requirement states -------------------------------------------------------------------
  const iso = (await k.store.table<FrameworkRow>("framework").find({ urn: "urn:fathom:iso27001:2022" }))!;
  const nodes = await k.store.table<NodeRow>("requirement_node").list({ framework_id: iso.id });
  const byRef = new Map(nodes.map((n) => [n.ref_id, n]));
  const req = (ref: string) => byRef.get(ref)!.id;
  const owners = [METTE, LARS, SOFIE, CAMILLA];
  const exclusions: Record<string, string> = {
    "A.7.12": "No owned cabling infrastructure: office is in a managed building; production runs in AWS.",
    "A.8.11": "No production personal data is used outside production; test data is synthetic (see A.8.33).",
    "A.7.14": "Covered by MDM wipe and certified disposal supplier; tracked under A.7.10 instead.",
  };
  for (const n of nodes) {
    if (!n.assessable) continue;
    if (exclusions[n.ref_id]) {
      await call("requirements.updateState", {
        id: n.id,
        depth: 0,
        exclusionReason: exclusions[n.ref_id],
        confirmDepthReduction: true,
      });
      continue;
    }
    const r = rand();
    const status =
      n.kind === "clause"
        ? r < 0.55
          ? "implemented"
          : r < 0.9
            ? "in_progress"
            : "not_started"
        : r < 0.4
          ? "implemented"
          : r < 0.75
            ? "in_progress"
            : "not_started";
    const owner = rand() < 0.8 ? owners[Math.floor(rand() * owners.length)] : null;
    await call("requirements.updateState", {
      id: n.id,
      status,
      ownerId: owner,
      implementationNote:
        status !== "not_started"
          ? `Implemented as part of the 2026 certification project (${n.ref_id}).`
          : null,
      reviewCycleMonths: 12,
      nextReviewAt: status === "implemented" ? daysFromNow(Math.floor(rand() * 400) - 40) : null,
    });
  }
  await call("requirements.updateState", {
    id: req("A.8.28"),
    maturity: 3,
    inclusionReason: "Required by IEC 81001-5-1 and risk R-03 (vulnerable dependencies).",
    status: "in_progress",
  });
  await call("requirements.approve", { id: req("A.5.1") });

  // --- assets ---------------------------------------------------------------------------------
  const assetNames: [string, string, string, number][] = [
    ["AudioFit cloud backend", "software", "confidential", 5],
    ["AudioFit mobile app", "software", "internal", 5],
    ["Hearing test results database", "information", "restricted", 5],
    ["Customer PII (clinics)", "information", "confidential", 4],
    ["Source code repository", "information", "confidential", 5],
    ["CI/CD pipeline", "service", "confidential", 4],
    ["AWS production account", "service", "restricted", 5],
    ["AWS staging account", "service", "internal", 3],
    ["Code signing keys", "information", "restricted", 5],
    ["Microsoft 365 tenant", "service", "confidential", 4],
    ["Developer laptops", "hardware", "confidential", 3],
    ["Office network", "hardware", "internal", 2],
    ["SeedDMS document server (NAS)", "hardware", "confidential", 4],
    ["Quality records (QMS)", "information", "confidential", 4],
    ["Technical documentation (DHF)", "information", "confidential", 4],
    ["Support ticket system", "service", "internal", 3],
    ["Payroll data", "information", "restricted", 3],
    ["Employee records", "information", "restricted", 3],
    ["Backups (S3 Glacier)", "service", "restricted", 4],
    ["Monitoring & logging stack", "service", "internal", 3],
    ["Password manager", "service", "restricted", 4],
    ["Website & marketing CMS", "service", "public", 1],
    ["Distributor portal", "software", "internal", 3],
    ["Audiometer calibration data", "information", "confidential", 3],
    ["Aarhus office", "site", "internal", 2],
    ["Key staff (R&D)", "people", "internal", 4],
    ["Firewall / VPN", "hardware", "confidential", 4],
    ["Mobile device management", "service", "internal", 3],
    ["Clinical evaluation data", "information", "restricted", 4],
    ["Release artefacts", "information", "confidential", 4],
  ];
  const assetIds: string[] = [];
  for (const [name, type, cls, crit] of assetNames) {
    const row = await call<{ id: string }>("asset.create", {
      name,
      asset_type: type,
      classification: cls,
      criticality: crit,
      owner_id: rand() < 0.9 ? owners[Math.floor(rand() * 4)] : null,
      description: null,
      next_review_at: daysFromNow(Math.floor(rand() * 300) - 20),
    });
    assetIds.push(row.id);
  }

  // --- controls -----------------------------------------------------------------------------
  const controlDefs: [string, string[], number, string][] = [
    ["MFA enforced for all accounts (Entra ID)", ["A.8.5", "A.5.17"], 6, "operating"],
    ["Quarterly access review", ["A.5.18", "A.8.2"], 3, "operating"],
    ["Dependency scanning in CI (SCA)", ["A.8.8", "A.8.28"], 1, "operating"],
    ["Mandatory code review via pull requests", ["A.8.28", "A.8.32", "A.8.4"], 3, "operating"],
    ["Static analysis (SAST) gate", ["A.8.28", "A.8.29"], 3, "implemented"],
    ["Encrypted backups with restore test", ["A.8.13"], 6, "operating"],
    ["Centralised logging and alerting", ["A.8.15", "A.8.16"], 6, "implemented"],
    ["Laptop disk encryption via MDM", ["A.8.1", "A.7.9"], 12, "operating"],
    ["Security awareness programme", ["A.6.3", "7.3"], 12, "operating"],
    ["Supplier security assessment", ["A.5.19", "A.5.21", "A.5.22"], 12, "implemented"],
    ["Incident response runbook and drills", ["A.5.24", "A.5.26"], 12, "planned"],
    ["Separate AWS accounts per environment", ["A.8.31", "A.8.22"], 12, "operating"],
  ];
  const controlIds: string[] = [];
  for (const [name, refs, freq, status] of controlDefs) {
    const c = await call<{ id: string }>("control.create", {
      name,
      status,
      owner_id: owners[Math.floor(rand() * 4)],
      test_frequency_months: freq,
      last_tested_at: status === "planned" ? null : daysFromNow(-Math.floor(rand() * 200)),
      control_kind: "technical",
      effectiveness: "unknown",
    });
    controlIds.push(c.id);
    for (const r of refs)
      await call("links.create", {
        fromType: "requirement",
        fromId: req(r),
        toType: "control",
        toId: c.id,
        relation: "implemented_by",
      });
  }
  for (let i = 0; i < 8; i++)
    await call("control_test.create", {
      title: `Test ${i + 1}: ${controlDefs[i]![0]}`,
      control_id: controlIds[i],
      tested_at: daysFromNow(-Math.floor(rand() * 120)),
      tester_id: ANDERS,
      result: i === 4 ? "fail" : i === 6 ? "partial" : "pass",
      notes: "Sample of 10 items inspected.",
    });

  // --- risks --------------------------------------------------------------------------------
  const riskDefs: [string, number, number, string, string, number, string[]][] = [
    [
      "Ransomware encrypts production data",
      3,
      5,
      "mitigate",
      "Immutable backups, EDR, restore tests",
      3,
      ["A.8.13", "A.8.7"],
    ],
    [
      "Credential phishing of developers",
      4,
      4,
      "mitigate",
      "MFA, awareness training, phishing simulation",
      18,
      ["A.8.5", "A.6.3"],
    ],
    [
      "Vulnerable open-source dependency shipped",
      4,
      4,
      "mitigate",
      "SCA in CI, SBOM, patch SLA",
      2,
      ["A.8.8", "A.8.28"],
    ],
    [
      "Unauthorised access to hearing test results",
      2,
      5,
      "mitigate",
      "RBAC, encryption at rest, access reviews",
      2,
      ["A.5.15", "A.8.3"],
    ],
    [
      "Cloud misconfiguration exposes S3 bucket",
      3,
      5,
      "mitigate",
      "IaC policies, AWS Config rules",
      6,
      ["A.8.9", "A.5.23"],
    ],
    ["Loss of code-signing key", 2, 5, "mitigate", "HSM-backed keys, dual control", 8, ["A.8.24"]],
    [
      "Key developer leaves (knowledge loss)",
      3,
      3,
      "accept",
      "Accepted: documentation & pairing practices",
      25,
      [],
    ],
    ["Supplier (cloud) outage", 2, 4, "transfer", "SLA with AWS, multi-AZ deployment", 6, ["A.5.30"]],
    ["Laptop theft", 3, 3, "mitigate", "Disk encryption, MDM remote wipe", 10, ["A.8.1"]],
    ["Insider data exfiltration", 2, 4, "mitigate", "DLP rules, logging", 3, ["A.8.12", "A.8.15"]],
    ["Unpatched office firewall", 3, 3, "mitigate", "Firmware patch schedule", 26, ["A.8.20"]],
    [
      "Incident not reported within NIS2 deadlines",
      2,
      4,
      "mitigate",
      "Runbook with 24h/72h checkpoints",
      4,
      ["A.5.24"],
    ],
    ["Test data contains real patient data", 2, 5, "avoid", "Synthetic data generator only", 3, ["A.8.33"]],
    [
      "Compromise of CI/CD pipeline",
      2,
      5,
      "mitigate",
      "Pinned actions, OIDC to cloud, branch protection",
      6,
      ["A.8.25", "A.8.32"],
    ],
    ["DDoS against AudioFit API", 2, 3, "transfer", "CDN / WAF service", 8, ["A.8.20"]],
    ["Misuse of admin utilities", 2, 3, "mitigate", "Restrict and log privileged utilities", 11, ["A.8.18"]],
    [
      "Uncontrolled changes in production",
      3,
      4,
      "mitigate",
      "Change management via PRs and release records",
      5,
      ["A.8.32"],
    ],
    ["Loss of QMS documents on NAS", 2, 4, "mitigate", "Nightly NAS snapshot + offsite copy", 13, ["A.8.13"]],
    ["Weak passwords on legacy systems", 3, 3, "undecided", "", 27, []],
    [
      "Physical break-in at office",
      2,
      2,
      "accept",
      "Accepted: alarm and locked server cabinet",
      25,
      ["A.7.2"],
    ],
    [
      "Privacy breach (GDPR) via support tickets",
      3,
      4,
      "mitigate",
      "Redaction guideline, retention limits",
      16,
      ["A.5.34"],
    ],
    ["Clock drift breaks audit logs", 1, 2, "accept", "NTP default config", 20, ["A.8.17"]],
    ["Distributor portal account takeover", 3, 4, "undecided", "", 23, []],
    ["Shadow IT SaaS tools", 3, 2, "mitigate", "SaaS approval process", 10, ["A.5.23"]],
    ["Malware via USB media", 1, 3, "mitigate", "USB storage blocked by MDM", 11, ["A.7.10"]],
  ];
  const riskIds: string[] = [];
  for (const [i, [title, l, imp, treatment, plan, assetIdx, refs]] of riskDefs.entries()) {
    const residual =
      treatment === "mitigate"
        ? {
            residual_likelihood: Math.max(1, l - 1),
            residual_impact: Math.max(1, imp - (rand() < 0.5 ? 1 : 0)),
          }
        : {};
    const r = await call<{ id: string }>("risk.create", {
      title,
      likelihood: l,
      impact: imp,
      treatment,
      treatment_plan: plan || null,
      ...residual,
      asset_id: assetIds[assetIdx - 1] ?? null,
      owner_id: owners[i % 4],
      status: treatment === "accept" ? "accepted" : treatment === "undecided" ? "open" : "treating",
      next_review_at: daysFromNow(Math.floor(rand() * 200) - 15),
      threat: null,
      vulnerability: null,
    });
    riskIds.push(r.id);
    for (const ref of refs)
      await call("links.create", {
        fromType: "requirement",
        fromId: req(ref),
        toType: "risk",
        toId: r.id,
        relation: "treats",
      });
  }
  await call("links.create", {
    fromType: "risk",
    fromId: riskIds[2]!,
    toType: "control",
    toId: controlIds[2]!,
    relation: "mitigated_by",
  });
  await call("links.create", {
    fromType: "risk",
    fromId: riskIds[1]!,
    toType: "control",
    toId: controlIds[0]!,
    relation: "mitigated_by",
  });

  // --- policies -----------------------------------------------------------------------------
  const policyDefs: [string, string, boolean][] = [
    ["Information Security Policy", "approved", true],
    ["Acceptable Use Policy", "approved", true],
    ["Access Control Policy", "approved", false],
    ["Secure Development Policy", "in_review", false],
    ["Supplier Security Policy", "draft", false],
  ];
  const policyIds: string[] = [];
  for (const [title, status, ack] of policyDefs) {
    const p = await call<{ id: string }>("policy.create", {
      title,
      version_label: "1.0",
      owner_id: METTE,
      status: "draft",
      requires_acknowledgement: ack,
      review_cycle_months: 12,
      summary: `${title} for Demo Audiometrics ApS.`,
      body: `# ${title}\n\nThis demo policy text was written for the Fathom demo.\n\n## Purpose\n\nSet expectations for staff and suppliers.\n\n## Rules\n\n1. Follow the rules.\n2. Report incidents immediately.`,
    });
    if (status === "approved") await call("policies.approve", { id: p.id });
    else if (status === "in_review") await call("policy.update", { id: p.id, status: "in_review" });
    policyIds.push(p.id);
  }
  await call("links.create", {
    fromType: "requirement",
    fromId: req("A.5.1"),
    toType: "policy",
    toId: policyIds[0]!,
    relation: "implemented_by",
  });
  await call("links.create", {
    fromType: "requirement",
    fromId: req("5.2"),
    toType: "policy",
    toId: policyIds[0]!,
    relation: "implemented_by",
  });
  await call("links.create", {
    fromType: "requirement",
    fromId: req("A.5.10"),
    toType: "policy",
    toId: policyIds[1]!,
    relation: "implemented_by",
  });
  await call("links.create", {
    fromType: "requirement",
    fromId: req("A.5.15"),
    toType: "policy",
    toId: policyIds[2]!,
    relation: "implemented_by",
  });
  await call("links.create", {
    fromType: "requirement",
    fromId: req("A.8.25"),
    toType: "policy",
    toId: policyIds[3]!,
    relation: "implemented_by",
  });

  // --- documents (internal + QMS references through the demo connector) ----------------------
  const doc = async (input: Record<string, unknown>) =>
    (await call<{ id: string }>("documents.create", input)).id;
  const hasDemoConnector = !!k.connectors.get("demo-qms");
  const scopeDoc = await doc({
    title: "ISMS Scope Statement",
    docType: "record",
    status: "approved",
    ownerId: METTE,
    reviewCycleMonths: 12,
    versionLabel: "1.2",
    body: "See organisation settings → scope.",
  });
  const riskMethod = await doc({
    title: "Risk Assessment Methodology",
    docType: "procedure",
    status: "approved",
    ownerId: LARS,
    reviewCycleMonths: 12,
    versionLabel: "2.0",
    body: "5×5 matrix, appetite 8, annual review.",
  });
  const objectivesDoc = await doc({
    title: "Security Objectives 2026",
    docType: "record",
    status: "approved",
    ownerId: METTE,
    reviewCycleMonths: 12,
    nextReviewAt: daysFromNow(-10),
  });
  let qm: string | null = null,
    sopDoc: string | null = null,
    sopCapa: string | null = null,
    trainingMatrix: string | null = null,
    mrMinutes: string | null = null,
    sopAudit: string | null = null;
  if (hasDemoConnector) {
    qm = await doc({
      title: "Quality Manual (QMS)",
      docType: "standard",
      status: "approved",
      external: { connectorId: "demo-qms", externalId: "101", versionId: "1", followLatest: false },
    });
    sopDoc = await doc({
      title: "SOP-004 Document Control",
      docType: "procedure",
      status: "approved",
      external: { connectorId: "demo-qms", externalId: "201", followLatest: true },
    });
    sopCapa = await doc({
      title: "SOP-011 CAPA",
      docType: "procedure",
      status: "approved",
      external: { connectorId: "demo-qms", externalId: "202", versionId: "1", followLatest: false },
    });
    sopAudit = await doc({
      title: "SOP-015 Internal Audit",
      docType: "procedure",
      status: "in_review",
      external: { connectorId: "demo-qms", externalId: "203", followLatest: true },
    });
    trainingMatrix = await doc({
      title: "Training Matrix 2026",
      docType: "record",
      status: "approved",
      external: { connectorId: "demo-qms", externalId: "301", versionId: "1", followLatest: false },
    });
    mrMinutes = await doc({
      title: "Management Review Minutes 2026",
      docType: "report",
      status: "approved",
      external: { connectorId: "demo-qms", externalId: "302", versionId: "1", followLatest: false },
    });
    const net = await doc({
      title: "Network Diagram",
      docType: "record",
      status: "approved",
      external: { connectorId: "demo-qms", externalId: "303", followLatest: true },
    });
    await call("links.create", {
      fromType: "requirement",
      fromId: req("7.5.3"),
      toType: "document",
      toId: sopDoc,
      relation: "evidence",
    });
    await call("links.create", {
      fromType: "requirement",
      fromId: req("10.2"),
      toType: "document",
      toId: sopCapa,
      relation: "evidence",
    });
    await call("links.create", {
      fromType: "requirement",
      fromId: req("A.8.20"),
      toType: "document",
      toId: net,
      relation: "evidence",
    });
    await call("links.create", {
      fromType: "requirement",
      fromId: req("9.2.2"),
      toType: "document",
      toId: sopAudit,
      relation: "evidence",
    });
    await call("externalRefs.refresh", {});
  }
  const checklist: [string, string | null][] = [
    ["iso27001:scope", scopeDoc],
    ["iso27001:policy", null],
    ["iso27001:risk-assessment-process", riskMethod],
    ["iso27001:risk-treatment-process", riskMethod],
    ["iso27001:objectives", objectivesDoc],
    ["iso27001:competence", trainingMatrix],
    ["iso27001:management-review", mrMinutes],
    ["iso27001:nonconformities", sopCapa],
    ["iso27001:org-determined", qm],
  ];
  for (const [key, d] of checklist)
    if (d)
      await call("links.create", {
        fromType: "checklist",
        fromId: key,
        toType: "document",
        toId: d,
        relation: "satisfied_by",
      });
  await call("links.create", {
    fromType: "checklist",
    fromId: "iso27001:policy",
    toType: "policy",
    toId: policyIds[0]!,
    relation: "satisfied_by",
  });

  // --- evidence -----------------------------------------------------------------------------
  const evid: [string, string, number, string][] = [
    ["MFA enforcement report (Entra ID)", "export", -40, "A.8.5"],
    ["Access review Q3 sign-off", "attestation", -95, "A.5.18"],
    ["Restore test 2026-H1", "screenshot", -200, "A.8.13"],
    ["SCA pipeline run", "link", -3, "A.8.8"],
    ["Awareness training attendance", "export", -380, "A.6.3"],
    ["Pen test report 2026", "document", -150, "A.8.29"],
    ["AWS Config compliance snapshot", "export", -20, "A.8.9"],
    ["Supplier assessment AWS", "document", -300, "A.5.23"],
  ];
  for (const [title, source, collected, ref] of evid) {
    const e = await call<{ id: string }>("evidence.create", {
      title,
      source,
      collected_at: daysFromNow(collected),
      freshness_days: 365,
      owner_id: owners[Math.floor(rand() * 4)],
      url: source === "link" ? "https://ci.example/pipelines/123" : null,
      description: null,
      document_id: null,
    });
    await call("links.create", {
      fromType: "requirement",
      fromId: req(ref),
      toType: "evidence",
      toId: e.id,
      relation: "evidence",
    });
  }

  // --- suppliers ------------------------------------------------------------------------------
  const sups: [string, string, string, boolean, number | null][] = [
    ["Amazon Web Services", "Cloud hosting (IaaS)", "high", true, -200],
    ["Microsoft", "Microsoft 365 / Entra ID", "high", true, -320],
    ["GitHub", "Source code hosting and CI", "high", true, -400],
    ["Zendesk", "Customer support", "medium", true, null],
    ["NordPay", "Payroll", "medium", true, -100],
    ["PCB Assembly A/S", "Accessory manufacturing", "low", false, -500],
  ];
  for (const [name, service, crit, data, assessed] of sups) {
    const s = await call<{ id: string }>("supplier.create", {
      name,
      service,
      criticality: crit,
      data_access: data,
      cloud_service: service.includes("Cloud") || name === "GitHub" || name === "Microsoft",
      assessment_cycle_months: 12,
      last_assessed_at: null,
      owner_id: LARS,
      notes: null,
    });
    if (assessed !== null)
      await call("supplier_assessment.create", {
        title: `${name} annual assessment`,
        supplier_id: s.id,
        assessed_at: daysFromNow(assessed),
        result: "approved",
        notes: "SOC 2 / ISO 27001 certificate reviewed.",
      });
  }

  // --- incidents ----------------------------------------------------------------------------
  await call("incident.create", {
    title: "Phishing e-mail clicked by sales employee",
    detected_at: daysFromNow(-60),
    severity: "medium",
    category: "phishing",
    status: "closed",
    handler_id: LARS,
    description: "Credential harvesting page; password reset within 30 min.",
    lessons_learned: "Add phishing simulation to awareness programme.",
    reportable: false,
  });
  await call("incident.create", {
    title: "API latency outage (35 min)",
    detected_at: daysFromNow(-12),
    severity: "high",
    category: "availability",
    status: "resolved",
    handler_id: CAMILLA,
    description: "Database connection pool exhaustion.",
    root_cause: "Missing pool limit after release 4.2.",
  });
  await call("incident.create", {
    title: "Lost developer laptop",
    detected_at: daysFromNow(-1),
    severity: "low",
    category: "physical",
    status: "investigating",
    handler_id: LARS,
    description: "Encrypted laptop left on train; remote wipe issued.",
  });

  // --- audits, findings, CAPA ---------------------------------------------------------------------
  const a1 = await call<{ id: string }>("audit.create", {
    title: "Internal ISMS audit 2026 (clauses 4–10)",
    audit_type: "internal",
    scope: "All ISMS clauses; sample of Annex A organisational controls.",
    planned_at: daysFromNow(-90),
    completed_at: daysFromNow(-80),
    lead_auditor_id: ANDERS,
    status: "reported",
    conclusion: "ISMS largely effective; 1 minor NC, 2 observations.",
  });
  const a2 = await call<{ id: string }>("audit.create", {
    title: "Stage 1 certification audit",
    audit_type: "certification",
    scope: "ISO/IEC 27001:2022 documentation review.",
    planned_at: daysFromNow(30),
    lead_auditor_id: null,
    status: "planned",
    conclusion: null,
  });
  const f1 = await call<{ id: string }>("finding.create", {
    title: "Access reviews not documented for M365 admin roles",
    audit_id: a1.id,
    finding_type: "minor_nc",
    clause: "A.5.18",
    status: "open",
    description: "No evidence of review for 2 of 5 admin role holders.",
  });
  await call("finding.create", {
    title: "Objectives lack measurable targets",
    audit_id: a1.id,
    finding_type: "observation",
    clause: "6.2",
    status: "addressed",
    description: "2 of 4 objectives have no metric.",
  });
  await call("finding.create", {
    title: "Consider automating evidence collection",
    audit_id: a1.id,
    finding_type: "opportunity",
    clause: "9.1",
    status: "open",
    description: null,
  });
  await call("finding.create", {
    title: "Draft document list prepared",
    audit_id: a2.id,
    finding_type: "observation",
    clause: "7.5",
    status: "open",
    description: "Pre-audit request list received.",
  });
  const nc1 = await call<{ id: string }>("nonconformity.create", {
    title: "Missing access review records",
    source: "audit",
    finding_id: f1.id,
    raised_at: daysFromNow(-79),
    owner_id: LARS,
    description: "See finding.",
    root_cause: "Review process not covering M365 admin roles.",
    due_at: daysFromNow(-5),
    status: "action_planned",
    qms_document_id: sopCapa,
  });
  const nc2 = await call<{ id: string }>("nonconformity.create", {
    title: "Backup restore test overdue",
    source: "review",
    raised_at: daysFromNow(-30),
    owner_id: CAMILLA,
    description: "H2 restore test not performed.",
    due_at: daysFromNow(20),
    status: "open",
    qms_document_id: null,
  });
  const nc3 = await call<{ id: string }>("nonconformity.create", {
    title: "Incident post-mortem not held",
    source: "incident",
    raised_at: daysFromNow(-50),
    owner_id: LARS,
    description: "API outage post-mortem missing.",
    root_cause: "No owner assigned in runbook.",
    due_at: daysFromNow(-20),
    status: "closed",
    qms_document_id: null,
  });
  await call("corrective_action.create", {
    action: "Extend quarterly access review to M365 admin roles",
    nonconformity_id: nc1.id,
    owner_id: LARS,
    due_at: daysFromNow(-3),
    status: "open",
  });
  await call("corrective_action.create", {
    action: "Schedule restore tests in calendar",
    nonconformity_id: nc2.id,
    owner_id: CAMILLA,
    due_at: daysFromNow(15),
    status: "open",
  });
  await call("corrective_action.create", {
    action: "Add post-mortem owner to incident runbook",
    nonconformity_id: nc3.id,
    owner_id: LARS,
    due_at: daysFromNow(-25),
    status: "verified",
    effectiveness_check: "Two subsequent incidents had post-mortems.",
    effective: true,
  });

  // --- objectives, training, management review, tasks ----------------------------------------------------
  const o1 = await call<{ id: string }>("objective.create", {
    title: "Achieve ISO 27001 certification",
    owner_id: METTE,
    target: "Certificate issued",
    due_at: daysFromNow(120),
    status: "on_track",
    plan: "Stage 1 in 30 days, stage 2 within 90 days.",
  });
  const o2 = await call<{ id: string }>("objective.create", {
    title: "Patch critical vulnerabilities within 7 days",
    owner_id: CAMILLA,
    target: "≥ 95 % within SLA",
    due_at: daysFromNow(200),
    status: "at_risk",
    plan: null,
  });
  await call("metric.create", {
    name: "Critical vulns patched within SLA",
    objective_id: o2.id,
    unit: "%",
    target_value: 95,
    direction: "higher",
    latest_value: 88,
    measured_at: daysFromNow(-7),
  });
  await call("metric.create", {
    name: "Annex A controls implemented",
    objective_id: o1.id,
    unit: "%",
    target_value: 100,
    direction: "higher",
    latest_value: 62,
    measured_at: daysFromNow(-2),
  });
  const t1 = await call<{ id: string }>("training.create", {
    title: "Security awareness 2026",
    training_type: "awareness",
    held_at: daysFromNow(-100),
    mandatory: true,
    description: "Phishing, passwords, incident reporting.",
  });
  const t2 = await call<{ id: string }>("training.create", {
    title: "Secure coding (OWASP Top 10)",
    training_type: "role_based",
    held_at: daysFromNow(-40),
    mandatory: false,
    description: null,
  });
  for (const [name, t] of [
    ["Mette Holm", t1],
    ["Lars Jensen", t1],
    ["Sofie Nielsen", t1],
    ["Camilla Dahl", t2],
    ["Lars Jensen", t2],
  ] as const)
    await call("training_record.create", {
      person_name: name,
      training_id: t.id,
      completed_at: daysFromNow(-90),
      result: "completed",
      user_id: null,
    });
  const mr = await call<{ id: string }>("management_review.create", {
    title: "Management review H1 2026",
    held_at: daysFromNow(-200),
    attendees: "CEO, Mette Holm, Lars Jensen, Sofie Nielsen",
    status: "minutes_approved",
    decisions: "Approve certification budget; add phishing simulation.",
    actions: "Lars: phishing simulation by Q3.",
  });
  await call("management_review.captureInputs", { id: mr.id });
  await call("tasks.create", {
    title: "Prepare stage 1 audit document list",
    dueAt: daysFromNow(10),
    assigneeId: METTE,
    status: "open",
  });
  await call("tasks.create", {
    title: "Quarterly access review",
    dueAt: daysFromNow(-2),
    assigneeId: LARS,
    status: "open",
    recurrenceMonths: 3,
    sourceType: "control",
    sourceId: controlIds[1],
  });
  await call("tasks.create", {
    title: "Update supplier register",
    dueAt: daysFromNow(25),
    assigneeId: SOFIE,
    status: "in_progress",
  });
  await call("tasks.create", {
    title: "Upgrade AudioFit backend dependencies",
    dueAt: daysFromNow(14),
    assigneeId: CAMILLA,
    status: "open",
    sourceType: "control",
    sourceId: controlIds[2],
  });

  // --- CVE watch: components (as from an SBOM) checked against the offline demo feed ---------------
  const backend = assetIds[0]!,
    app = assetIds[1]!,
    fw = assetIds[26]!;
  const comps: [string, string, string, string | null, string][] = [
    [
      "org.apache.logging.log4j:log4j-core",
      "maven",
      "2.14.1",
      "pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1",
      backend,
    ],
    ["lodash", "npm", "4.17.20", "pkg:npm/lodash@4.17.20", app],
    ["minimist", "npm", "1.2.8", "pkg:npm/minimist@1.2.8", app],
    ["react", "npm", "19.2.0", "pkg:npm/react@19.2.0", app],
    ["openssl", "debian", "3.0.6", null, fw],
    ["fastify", "npm", "5.6.1", "pkg:npm/fastify@5.6.1", backend],
  ];
  const compIds: string[] = [];
  for (const [name, ecosystem, version, purl, asset] of comps)
    compIds.push(
      (
        await call<{ id: string }>("component.create", {
          name,
          ecosystem,
          version,
          purl,
          asset_id: asset,
          owner_id: CAMILLA,
          watched: true,
        })
      ).id,
    );
  const feed = new DemoVulnFeed();
  const rows = comps.map(([name, ecosystem, version, purl], i) => ({
    id: compIds[i]!,
    name,
    ecosystem,
    version,
    purl,
  }));
  const results = await feed.query(rows);
  const kev = await feed.knownExploited();
  await call("vulns.applyResults", {
    feed: feed.name,
    checked: compIds,
    results: Object.fromEntries(results),
    kev: Object.fromEntries([...kev].map(([k, v]) => [k, { dueDate: v.dueDate }])),
  });
  const openssl = (await k.store.table("vuln_finding").list({ cve_id: "CVE-2022-3602" }))[0];
  if (openssl)
    await call("vulnerability.update", {
      id: openssl.id,
      status: "mitigating",
      justification:
        "Firewall firmware update scheduled with vendor; TLS client certificate parsing disabled meanwhile.",
    });

  // Phishing training: two rounds that show people getting better at it, and one to start.
  const example = (id: string) => EXAMPLES.en.find((x) => x.id === id)!;
  const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
  for (const [id, days, clicked, reported] of [
    ["parcel", 120, 3, 1],
    ["password", 30, 1, 4],
    ["document", null, 0, 0],
  ] as const) {
    const { title, fromName, subject, html, signs } = example(id);
    const round = await call<{ id: string }>("phishing.save", {
      title,
      language: "en",
      fromName,
      subject,
      html,
      signs,
      audience: { kind: "all" },
      spreadDays: 3,
    });
    if (days === null) continue;
    // Written as if it had been sent: the demo sends nothing, whatever mail server there is.
    const people = await users.list({}, { orderBy: [{ column: "id" }] });
    await k.store.table("phishing_mail").insertMany(
      people.map((u, n) => ({
        id: newId(),
        created_at: day(days),
        updated_at: day(days),
        round_id: round.id,
        user_id: u.id,
        token: newId(),
        send_at: day(days),
        sent_at: day(days),
        attempts: 0,
        error: null,
        clicked_at: n < clicked ? day(days) : null,
        reported_at: n >= clicked && n < clicked + reported ? day(days) : null,
      })),
    );
    await k.store.table("phishing_round").update(round.id, { status: "running", started_at: day(days) });
    await call("phishing.finish", { id: round.id });
    await k.store.table("phishing_round").update(round.id, { finished_at: day(days - 7) });
  }
}

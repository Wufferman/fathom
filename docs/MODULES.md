# Modules

Modules are enabled in **Admin → Modules**. Disabling a module hides its navigation, pages and API (operations answer
404 `module_disabled`); its data is kept and reappears when it is enabled again. Enabling a module that depends on
another asks to enable the dependency as well.

| Id                  | Name                              | Default | Depends on                     |
| ------------------- | --------------------------------- | ------- | ------------------------------ |
| `assets`            | Assets                            | on      |                                |
| `risks`             | Risks                             | on      | assets (optional)              |
| `controls`          | Controls and tests                | on      |                                |
| `policies`          | Policies and acknowledgements     | on      |                                |
| `evidence`          | Evidence                          | on      |                                |
| `incidents`         | Incidents (NIS2 reporting fields) | off     |                                |
| `suppliers`         | Suppliers                         | off     |                                |
| `audits`            | Internal audits                   | off     |                                |
| `capa`              | Nonconformities and CAPA          | off     | audits (optional)              |
| `management-review` | Management review                 | off     |                                |
| `objectives`        | Objectives and metrics            | off     |                                |
| `training`          | Training and awareness            | off     |                                |
| `reporting`         | Reporting                         | on      |                                |
| `integrations`      | QMS integration                   | on      |                                |
| `framework-mapping` | Framework mapping and coverage    | off     |                                |
| `vulnerabilities`   | CVE watch                         | off     | assets (optional)              |
| `phishing`          | [Phishing training](PHISHING.md)  | off     | training, incidents (optional) |

"Default" applies on first boot without the wizard; the setup wizard's starter templates enable their own sets (for
example the medical-device template adds audits, CAPA, management review, framework mapping and CVE watch).

## CVE watch (`vulnerabilities`)

Tracks software components your organisation runs or ships and raises findings for known vulnerabilities.

- **Components:** add manually (name, version, ecosystem: npm, PyPI, Maven, Go, NuGet, crates.io, RubyGems,
  Packagist, Debian, Alpine …, optional purl) or import a CycloneDX or SPDX JSON SBOM. Components can be linked to assets.
- **Checks:** _Check now_ or a background job query [OSV.dev](https://osv.dev) in batches and enrich results with the
  CISA Known Exploited Vulnerabilities catalogue. Findings get a CVSS v3 base score, severity, aliases (CVE/GHSA),
  fixed versions and references. A finding is closed automatically as _fixed_ when a later check no longer reports it.
- **Triage:** statuses triage → mitigating → fixed, or _not affected_ / _risk accepted_ (both require a justification).
- **Due dates:** configurable SLA days per severity (defaults: critical 7, high 30, medium 90, low 180); a KEV due date
  overrides the SLA when earlier.
- **Dashboard:** next actions for known-exploited, overdue and critical findings and for components not checked
  recently; metric `vulns.open`; management review input.
- **Requirement panel:** shown on ISO/IEC 27001 A.8.8 (technical vulnerabilities) at depth Manage or above.

Server configuration:

| Variable                  | Default | Meaning                                                                     |
| ------------------------- | ------- | --------------------------------------------------------------------------- |
| `VULN_FEED`               | `osv`   | `osv` (OSV.dev + CISA KEV), `demo` (offline sample data), `off` (no checks) |
| `VULN_CHECK_INTERVAL_SEC` | `86400` | Background check interval while the module is enabled (minimum 3600)        |

Outbound hosts used: `api.osv.dev` and `www.cisa.gov` (HTTPS only, redirects refused). Only component name, version
and ecosystem are sent. The in-browser demo uses the offline sample feed.

## Writing a module

A module is a workspace package under `modules/<id>` exporting a `ModuleDefinition` (`@fathom/module-sdk`) and,
optionally, a UI definition from `./ui`:

```ts
import type { ModuleManifest } from "@fathom/core";

export const myModule: ModuleManifest = {
  id: "my-module",
  version: "0.1.0",
  displayName: "My module",
  description: "…",
  category: "operations",
  defaultEnabled: false,
  dependsOn: [{ id: "assets", optional: true }],
  migrations: [/* dialect-neutral DSL */],
  permissions: [
    { id: "mine.read", description: "…" },
    { id: "mine.write", description: "…" },
  ],
  ops: [/* defineOp({ name, method, path, input, permission, mutates, handler }) */],
  settingsSchema: z.object({/* … */}),
  nextActions: async (ctx) => [],
  reviewInputs: async (ctx) => [],
  metrics: async (ctx) => [],
};
```

The UI half (`./ui`, a `ModuleUi` from `@fathom/module-sdk`) contributes nav items, pages, requirement panels
(`minDepth`, optional `appliesTo`), a sentence that sums a record up (`entitySummaries`) and entity detail extras.
A nav item names its `area`: the menu shows areas, and the pages of one area are tabs of each other.

Most record types use `defineEntityModule` (from `@fathom/core`) (fields, list columns, computed columns, validation), which generates the
CRUD operations `<type>.list/get/create/update/delete`, list and detail pages, and history. Register the module in
`packages/registry/src/modules.ts` and its UI in `apps/web/src/modules.ts`, add English and Danish strings, and
add tests.

To add a field to an entity that has already shipped, give it `addedIn: "0002_<what>"`. The first table then stays
as it was and the kit generates an `addColumn` migration with that name, so existing installations and fresh ones
end with the same columns. Fields with the same `addedIn` share one migration.

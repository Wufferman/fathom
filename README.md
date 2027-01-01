# Fathom

A modular, open-source information security management system (ISMS) for small and medium organisations,
with first-class links to an existing QMS/DMS. Built for ISO/IEC 27001:2022, with NIS2, NIST CSF 2.0,
IEC 81001-5-1 and ISO 13485 crosswalks.

**Status:** pre-release (0.1.0). Licence Apache-2.0 (placeholder, see `LICENSE`).

## Why it is different

- **Depth per requirement.** Each requirement is _Not applicable_, _Track_, _Manage_ or _Assure_. Set depth globally,
  per framework, per section, per tag (e.g. ISO/IEC 27002 attributes) or per requirement, and the UI shows exactly
  the fields, panels and evidence that depth needs. Clauses 4–10 can never be excluded, and every exclusion needs a
  justification that flows into the Statement of Applicability.
- **Modules you switch on and off.** Assets, risks, controls, policies, evidence, incidents, suppliers, audits, CAPA,
  management review, objectives, training, reporting, QMS integration, framework mapping and CVE watch. Disabling a
  module hides it and its API; data is kept.
- **The QMS stays the system of record.** Controlled documents are referenced by stable ID and version (pinned, or
  "follow latest"), previewed inline (PDF, DOCX, XLSX, images; Office formats via Gotenberg) and flagged when a newer
  version appears. A standalone gateway ships a SeedDMS adapter.
- **A CVE watch that maintains itself.** Connect [archlens](https://github.com/Wufferman/archlens) and a chat
  webhook: the services' components are read from their GitHub/Gitea code, checked daily against OSV.dev, the NVD
  and CISA KEV, and new or exploited vulnerabilities are sent to the right people, with fix-by dates and NIS2/CRA
  reporting deadlines. See [docs/VULNERABILITIES.md](docs/VULNERABILITIES.md).
- **Secure sign-in.** Optional two-step verification (TOTP) and OpenID Connect single sign-on; signed release images.
- **Part of a bigger whole, if you like.** Optionally joins [Atrium](https://github.com/Wufferman/atrium): one
  sign-in and navigation with your other systems, Fathom's tools for AI clients, and the inventory from any system
  that provides it. See [docs/ATRIUM.md](docs/ATRIUM.md).
- **Your brand.** Name, accent colour and logo can be changed from Admin → Branding or set per installation.
- **Runs anywhere.** PostgreSQL, MySQL 8 or SQLite on a server, or entirely in the browser (SQLite WASM + IndexedDB)
  as a static demo.

## Try it

- **In-browser demo:** build with `pnpm --filter @fathom/web run build:local` and open `apps/web/dist`, or use the
  GitHub Pages deployment of this repository. It is seeded with the fictional _Demo Audiometrics ApS_; data stays in
  your browser.
- **Docker (SQLite, single container):**

```bash
cp .env.example .env
```

```bash
docker compose --profile sqlite up -d
```

Open http://localhost:8080 and create the first administrator. Use `--profile postgres` or `--profile mysql` for a
database server, and add `--profile connector --profile preview` for the QMS gateway and Office previews.
See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Develop

Requirements: Node 24.7 or later, pnpm 10.

```bash
pnpm install
```

```bash
pnpm --filter @fathom/web run dev:local
```

```bash
pnpm run typecheck && pnpm run test && pnpm run lint
```

```bash
pnpm run e2e
```

`pnpm --filter @fathom/server run dev` starts the API (SQLite in `./.data` by default; `SEED_DEMO=true` seeds demo data),
and `pnpm --filter @fathom/web run dev` serves the SPA against it.

## Documentation

The documentation is also published as a site next to the demo (GitHub Pages, `/docs/`); build it locally with
`pnpm run docs:build` or browse it with `pnpm run docs:dev`.

| Topic                                    |                                                    |
| ---------------------------------------- | -------------------------------------------------- |
| Architecture                             | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)       |
| Modules and how to write one             | [docs/MODULES.md](docs/MODULES.md)                 |
| Framework packs and the licensing policy | [docs/FRAMEWORK_PACKS.md](docs/FRAMEWORK_PACKS.md) |
| QMS connectors, gateway and SeedDMS      | [docs/CONNECTORS.md](docs/CONNECTORS.md)           |
| Deployment and configuration             | [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)           |
| Two-step verification and single sign-on | [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md)   |
| Phishing training                        | [docs/PHISHING.md](docs/PHISHING.md)               |
| CVE watch, archlens and notifications    | [docs/VULNERABILITIES.md](docs/VULNERABILITIES.md) |
| Name, colours and logo (white-labelling) | [docs/WHITE-LABELLING.md](docs/WHITE-LABELLING.md) |
| Joining Atrium                           | [docs/ATRIUM.md](docs/ATRIUM.md)                   |
| Decisions                                | [docs/adr](docs/adr)                               |
| Milestone plans and status               | [docs/plans](docs/plans)                           |
| Security policy                          | [SECURITY.md](SECURITY.md)                         |

## Standards content

ISO/IEC standards are copyrighted. Bundled ISO/IEC packs contain **structure only**: identifiers, hierarchy and short
paraphrased titles (at most 8 words), checked in CI by `pnpm run lint:packs`. Licensees can import their own licensed
wording into their own instance; it is never part of this repository or the demo.

## Author

Made by [Jeff B. Stampe](https://jeffstampe.dk).

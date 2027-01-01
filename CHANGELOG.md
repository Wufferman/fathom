# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **Phishing training**, a new module: training mails in English and Danish from easy to hard, sent over some days to the
  people you choose. Whoever clicks sees what gave the mail away; whoever reports it is told they got it right. Totals
  for everyone, names only with a permission and logged. See `docs/PHISHING.md`.
- Training mails can be styled, with a toolbar or as HTML, and always carry a plain-text version as well.
- **Report a suspicious mail**: open to everyone; a real one becomes an incident.
- **Mail server in the browser** (Admin → Mail): server, encryption, sign-in, sender and recipients, with a test mail.
  The environment variables remain the default. `SECRET_KEY` encrypts the saved password.
- Search and jump with Ctrl+K (⌘K, or `/`): pages, and records of every kind the person may see. Documents, tasks and
  requirements are now in Atrium's search too.
- What is overdue or has a deadline shows on Atrium's home page (`attention@1`).
- A backup of a SQLite database every night (`BACKUP_HOUR`, `BACKUP_KEEP`, `BACKUP_DIR`),
  storing only what changed.
- `incident.create@1` for Atrium: uptime monitors such as Watchkeeper record outages in the incident log and keep
  them current (timeline, resolution, postmortem). Incidents gain "Reported by", a link to the source and a timeline.
- Atrium SDK 0.2: joining Atrium needs only `ATRIUM_URL` and `ATRIUM_CONNECT_TOKEN` (the client secret follows from
  the token; `ATRIUM_CLIENT_SECRET` is optional). Fathom asks Atrium for quantum-safe ML-DSA-65 token and event
  signatures, falling back to RS256 on Node before 24.7. The image and CI run Node 24.
- CVE watch takes its component inventory from archlens (`ARCHLENS_*`): packages and container images found in each
  service's GitHub/Gitea code, kept up to date daily, with an asset per app, store and system. "Check now" refreshes
  first.
- Server products identified by CPE (PostgreSQL, nginx, Node.js, …) are checked against the NVD (`VULN_NVD`,
  `NVD_API_KEY`); SBOM imports keep CPEs.
- Notifications about new, newly exploited and reopened vulnerabilities to a chat webhook (Slack, Teams, generic)
  and by e-mail to a mailbox and the component owners (`NOTIFY_*`, `SMTP_URL`), from a configurable severity.
- EU Cyber Resilience Act reporting on vulnerability findings (24 h early warning, 72 h notification, final report)
  and the NIS2 one-month final report on incidents, with deadlines on the dashboard.
- Entity fields can be added to existing modules with `addedIn`; the kit generates the `addColumn` migration.
- Guide: [CVE watch](docs/VULNERABILITIES.md), including what ISO/IEC 27001, NIS2, the CRA and medical-device
  standards ask for; ADR-014.

- Two-step verification with TOTP (authenticator apps), single-use recovery codes and an admin reset.
- Single sign-on with OpenID Connect (PKCE), optional account provisioning, claim-to-role mapping and a domain allowlist.
- White-labelling: product name, tagline, accent colour (generated palette with a contrast check), light and dark
  logos and the "Powered by" line, set in Admin → Branding or with `BRAND_*` / `VITE_BRAND_*` variables;
  `BRAND_LOCKED` fixes them per installation.
- Release images are signed with cosign and carry CycloneDX SBOM and build-provenance attestations; Dependabot.
- Performance benchmark at 10 000 requirements and 5 000 risks with budgets, run in CI on SQLite and PostgreSQL.
- Documentation site (VitePress) published with the demo on GitHub Pages; guides for authentication and
  white-labelling; ADRs 009–013.
- Playwright suite also runs against the server runtime (closes the M2 gap).

### Changed

- **MCP: 4 tools instead of 73** for AI clients: `list_records` (filter, count and sort any kind of record),
  `get_record` (one record with what it is linked to), `search` and `report`. Answers are short tables with names
  instead of ids, and lists have a limit. They still only read, with the person's own Fathom role.
- **A calmer interface.** The menu has nine entries instead of over thirty; related pages are tabs. Experience mode,
  language and dark mode moved into the account menu. Lists mark only what stands out.
- The dashboard shows only the numbers that need action, each with its reason, and one line per framework.
- A risk opens with a sentence about how bad it is; empty fields are hidden; history reads as sentences with names
  instead of ids. Coverage names every requirement, with its colours explained at the top.
- For module authors: a nav item has an `area` instead of a `group`, and `entitySummaries` sums a record up.
- `TRUST_PROXY` now defaults to believing proxies on private networks about the caller's address, which a caller from
  the internet cannot forge; name proxies on public addresses there.
- Far fewer packages from others (see "Dependencies" in [SECURITY.md](SECURITY.md)): SQLite and password hashing are Node's own,
  and Excel files, QR codes, mail, cookies, security headers, rate limits and routing are our own code. Databases and
  passwords stay as they are. The Docker image is one bundle without `node_modules`; its build no longer installs
  packages outside the lockfile. Running from source needs Node 24.7.
- New releases of packages are taken after a week, and only with the same proof of origin as before; Actions and base images are
  fixed to a commit or digest.
- A component the feed could not check (no package URL, exact version or CPE, or a failed lookup) is no longer
  counted as checked, so its findings are never closed by mistake; the CVE watch page counts such components.

- The product is now called **Fathom**. Package scope `@fathom/*`, framework URNs `urn:fathom:`, session cookie
  `fathom_session` (`__Host-fathom_session` over HTTPS). Existing pre-release installations need to sign in again.
- Default accent colour is `#0f766e` (meets WCAG AA for white text).
- Security headers tightened: no `'unsafe-eval'`, HSTS and `upgrade-insecure-requests` only over HTTPS,
  `X-Frame-Options: DENY`, Permissions-Policy, `Cache-Control: no-store` on the API, long caching only for hashed assets.
- Statement of Applicability, checklist and requirement views resolve links in batches (SoA on PostgreSQL at 10k
  requirements: 6.3 s → 0.2 s); long lists are paged at 200 rows and the requirements filter no longer blocks typing.

## [0.1.0] - 2026-12-12

### Added

- Monorepo (pnpm + Turborepo), strict TypeScript, ESLint, Prettier, GitHub Actions (ci, release, pages).
- Data layer on Kysely with a dialect-neutral migration DSL, per-module migration ledger and a repository conformance
  suite that runs on SQLite, PostgreSQL, MySQL 8 and sql.js (browser).
- Browser runtime: SQLite WASM persisted to IndexedDB; the same core services run in the browser and on the server.
- Core: organisation and scope, users and roles (RBAC), sessions, hash-chained audit log with `verify-audit` CLI,
  tasks with recurrence, links between any records, documents with external references.
- Module system with dependencies, settings, migrations, nav/pages/panels contributions; Admin → Modules.
- Framework engine: JSON/YAML/CSV packs, ISO/IEC 27001:2022 structure pack with ISO/IEC 27002 attribute tags,
  NIST CSF 2.0, NIS2 outline, IEC 81001-5-1 outline, ISO 13485 shared processes, crosswalks; user-text import (CSV/XLSX).
- Depth engine (explicit > section > tag > framework > global), bulk depth editor with impact preview,
  SoA (XLSX/CSV/print), mandatory-documents checklist, requirement approval and maturity at Assure depth.
- Setup wizard with starter templates, dashboard ("Next 5 things"), experience modes, English and Danish.
- Modules: assets, risks (configurable matrix), controls and tests, policies with acknowledgements, evidence with
  freshness, incidents (NIS2 reporting fields), suppliers, internal audits and findings, nonconformities/CAPA (internal or QMS
  reference), management review with auto-built inputs, objectives and metrics, training, reporting, QMS integration,
  framework mapping with coverage.
- **CVE watch** module (opt-in): watched components (manual or CycloneDX/SPDX SBOM import) checked against OSV.dev
  with CISA KEV enrichment, CVSS v3 scoring, SLA-based fix-by dates, A.8.8 requirement panel.
- Connector SDK, Connector Protocol v1 (bearer token + optional HMAC), standalone gateway with SeedDMS adapter
  (session or API key, folder and document allowlist, polling change detection) and a mock; pin/follow references
  with "newer version" banners.
- Inline preview: PDF (pdf.js), DOCX (docx-preview in a sandboxed iframe with a strict CSP), XLSX (read-only),
  CSV, images; PDF renditions through Gotenberg.
- Server: Fastify, Zod-validated op routes, OpenAPI at `/api/openapi.json`, docs at `/api/docs`, CSP and security
  headers, CSRF protection, rate-limited login, argon2id.
- Docker image (non-root, read-only filesystem) and Compose profiles sqlite/postgres/mysql/preview/connector.
- Playwright end-to-end suite against the in-browser demo (15 tests).

### Known gaps

See [docs/plans/README.md](docs/plans/README.md): OIDC, TOTP, OSCAL import, cosign signing, performance budget tests,
Dexie fallback and running the e2e suite against the server runtime are not done yet.

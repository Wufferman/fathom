# Architecture

## Overview

```
apps/web  (React SPA) ──► Api interface ─┬─ HttpApi ──► apps/server (Fastify) ──► Kernel ──► Kysely ──► Postgres / MySQL / SQLite
                                          └─ LocalApi ─────────────────────────► Kernel ──► Kysely ──► sql.js + IndexedDB
apps/server ──HTTPS + bearer/HMAC──► apps/connector-gateway ──► SeedDMS (or mock / other adapters)
apps/server ──HTTPS──► Gotenberg (optional, Office → PDF), api.osv.dev / www.cisa.gov (optional, CVE watch)
```

The same domain code (`packages/core` + `modules/*`) runs on the server and in the browser. The SPA talks to an
`Api` interface; in server mode it is HTTP, in local mode it invokes the kernel in-process.

## Packages

| Package                    | Responsibility                                                                                                                                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/db`              | Kysely setup for each dialect, dialect-neutral migration DSL, migration ledger per module, `KyselyStore` (CRUD, filters, transactions, after-commit hooks), repository conformance suite.                                                 |
| `packages/storage-browser` | sql.js database persisted to IndexedDB (debounced save after commit), reset/export/import.                                                                                                                                                |
| `packages/core`            | Kernel (`defineOp`, `invoke`, permissions, transactions, module enable checks, services), core migrations, auth/session ops, RBAC, audit log, tasks, links, documents, frameworks, depth engine, SoA, checklist, dashboard, setup wizard. |
| `packages/module-sdk`      | UI side of the module contract (`ModuleUi`: nav, pages, requirement panels, entity extras). The server-side manifest and the `defineEntityModule` entity kit live in `packages/core`.                                                     |
| `packages/framework-packs` | Pack schema (Zod), bundled packs, crosswalks, starter templates, licensing lint helpers.                                                                                                                                                  |
| `packages/connector-sdk`   | Connector interface, Connector Protocol v1 client/server helpers, HMAC signing, SeedDMS adapter, mock adapter.                                                                                                                            |
| `packages/preview`         | PDF/DOCX/XLSX/CSV/image renderers for the browser.                                                                                                                                                                                        |
| `packages/formats`         | Our own Excel reader and writer, and QR codes; for the browser, without dependencies.                                                                                                                                                     |
| `packages/ui`              | Tailwind component kit and domain widgets (entity list/form, history, status badges, link picker).                                                                                                                                        |
| `packages/registry`        | The list of bundled modules, kernel factory, demo seed ("Demo Audiometrics ApS").                                                                                                                                                         |
| `packages/testing`         | Shared test helpers.                                                                                                                                                                                                                      |
| `apps/server`              | Fastify HTTP server: op routes generated from the kernel, OpenAPI, sessions, CSRF, security headers, static SPA, background jobs (connector refresh, CVE checks), CLI (`migrate`, `verify-audit`).                                        |
| `apps/connector-gateway`   | Standalone service exposing configured connectors over Connector Protocol v1, with polling change detection.                                                                                                                              |
| `apps/web`                 | React 19 SPA (Vite, Tailwind v4, TanStack Query, i18next).                                                                                                                                                                                |
| `modules/*`                | Feature modules; each owns its tables, ops, permissions and UI.                                                                                                                                                                           |

## Kernel and operations

Every capability is an _operation_ (`defineOp`) with a name, HTTP method/path, Zod input, required permission and a
handler. `kernel.invoke(name, input, actor)` validates input, checks that the owning module is enabled
(`module_disabled` otherwise, rendered as 404), checks the permission, and runs mutating operations in a transaction
with an audit entry. Handlers call other operations with `ctx.call`, which reuses the same transaction. The server
exposes each operation as a REST route; the browser calls the same operations directly.

Kernel _services_ (`KernelOptions.services`, `kernel.service<T>(name)`) inject runtime-specific dependencies such
as the CVE feed (OSV on the server, an offline sample in the browser) without the module knowing the runtime.

## Data

- Primary keys are UUIDv7 strings; timestamps are ISO strings; JSON columns are text on SQLite/MySQL and `jsonb` on Postgres.
- Each module has its own migrations and ledger rows; disabling a module never drops data.
- Audit log: `audit_log` rows with `prev_hash` and `hash = sha256(prev_hash + canonical JSON)`.

## Depth engine

Effective depth for a requirement is resolved by precedence: explicit setting > nearest ancestor node > tag rule >
framework default > global default > 1 (Track). Management-system clauses 4–10 have a floor of 1. Lowering depth with
existing data asks for confirmation (`confirm_required`); the data is kept and hidden.

## Modules

See [MODULES.md](MODULES.md). Modules contribute navigation, pages, requirement panels (filtered by minimum depth and
an optional `appliesTo` predicate), dashboard next actions, metrics and management review inputs.

## Documents and connectors

See [CONNECTORS.md](CONNECTORS.md). The ISMS stores references (`connectorId`, `externalId`, version, pin/follow) and
metadata snapshots, never QMS file content. Content is streamed through the server for previews.

## Authentication

Password sign-in with optional TOTP and OpenID Connect live in `@fathom/core` (`ops/system.ts`, `totp.ts`, `sso.ts`);
the server adds only the OIDC redirect endpoints (`apps/server/src/oidc.ts`, `openid-client`). Both paths end in
`createSession`, which records the method on the session and audits the sign-in. See
[AUTHENTICATION.md](AUTHENTICATION.md).

## Branding

`branding.get` (public) resolves the product name, tagline, accent colour and logos from installation defaults
(the `brandingDefaults` kernel service, fed by `BRAND_*` or `VITE_BRAND_*`) and organisation settings, and returns an
OKLCH-generated accent palette. `BrandingProvider` in `@fathom/ui` writes the palette into the Tailwind `--color-accent-*`
variables and updates title, favicon and theme colour; `public/theme-init.js` re-applies the cached values before the
first paint. See [WHITE-LABELLING.md](WHITE-LABELLING.md).

## Performance

Lists resolve links in batches and long tables are paged on the client (200 rows). `apps/server/perf/run.ts` seeds
10 000 requirements and 5 000 risks and checks operation budgets in CI (ADR-011).

## Security

See [../SECURITY.md](../SECURITY.md) and [SECURITY-HEADERS.md](SECURITY-HEADERS.md).

## Decisions

Architecture decisions are recorded in [adr](adr/README.md).

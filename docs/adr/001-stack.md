# ADR-001: Technology stack

Status: accepted (2026-12)

## Context

The product must run as a server (Postgres, MySQL 8, SQLite) and fully in the browser for a static demo, be easy for
small organisations to self-host and easy for contributors to extend with modules.

## Decision

- TypeScript everywhere (strict), Node 24, pnpm workspaces + Turborepo; packages export TypeScript source and are
  bundled by Vite (web) or `tsc` (server).
- Server: Fastify 5, Zod for input validation and OpenAPI generation, Node's own Argon2id for password hashing.
- Data: Kysely as the query builder for all four targets.
- Web: React 19, Vite 7, Tailwind CSS v4, TanStack Query, i18next.
- Tests: Vitest for units and the repository conformance suite, Playwright for end-to-end tests.

## Consequences

One language and one domain layer for server and browser. Kysely keeps SQL explicit without an ORM's runtime
model. Dialect differences are handled by the migration DSL and the conformance suite.

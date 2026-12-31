# ADR-002: Storage and the in-browser runtime

Status: accepted (2026-12)

## Context

The GitHub Pages demo must persist data across reloads without a server, using the same domain code.

## Decision

- In the browser, use sql.js (SQLite compiled to WASM) through Kysely, with the whole database exported to IndexedDB
  after each committed write (debounced). The kernel runs on the main thread (`LocalApi`).
- No Web Worker and no Dexie fallback in this release: the demo data set is small (a few thousand rows), exports take
  milliseconds, and a worker would add a message-passing layer around every operation. IndexedDB is available in all
  supported browsers.
- Server dialects: SQLite (Node's own, `node:sqlite`), PostgreSQL (pg), MySQL 8 (mysql2). A shared conformance suite runs the
  same repository tests against all four targets in CI.

## Consequences

The prompt's Dexie fallback and worker isolation are deferred (see docs/plans/M1.md). If the demo grows or main-thread
jank appears, moving the kernel and sql.js into a worker is contained behind the `Api` interface.

# ADR-011: Performance at 10 000 requirements and 5 000 risks

Status: accepted (2026-12)

## Context

M12 sets a scale target. Measurements showed the SoA taking over six seconds on PostgreSQL (one link query per
requirement) and the requirements page rendering 108 000 DOM nodes, with filter typing blocked for 30 seconds.

## Decision

- Resolve links in batches (`resolveLinksBatch`, `IN` lists of at most 500 ids) and replace linear lookups with maps.
- Page long client-side lists at 200 rows (`usePaged`, `Pager`), with "show all" and automatic show-all for printing.
  No virtualised table: paging keeps native find, printing and accessibility simple.
- Filter input uses `useDeferredValue` so typing stays responsive.
- A repeatable benchmark (`pnpm --filter @fathom/server run perf`) seeds the target volume and fails when an operation
  exceeds its budget; CI runs it on SQLite and PostgreSQL.

## Consequences

All measured operations finish in under about 250 ms on PostgreSQL and SQLite at target volume. Server-side
pagination is not needed yet; the list operations still return all rows and can gain paging when an installation
outgrows this.

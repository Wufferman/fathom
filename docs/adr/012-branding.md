# ADR-012: Product name Fathom and white-labelling

Status: accepted (2026-12)

## Context

The project had a working name. The owner chose **Fathom** and asked that the product be easy to white-label by
name, colour scheme and logo.

## Decision

- Rename packages, identifiers, cookies, storage keys and framework URNs (`urn:fathom:`) in one change while the
  project is pre-release, so no data migration is needed.
- Branding is data, not a build: organisation settings hold the admin's choices; installation defaults come from
  `BRAND_*` variables (server) or `VITE_BRAND_*` (static demo). `BRAND_LOCKED` lets a host fix the branding.
- One accent colour generates the full Tailwind palette in OKLCH at runtime, keeping the given colour at the nearest
  shade. Neutral colours are not brandable, which keeps contrast and dark mode predictable.
- Logos are data URLs (≤ 256 KB) stored with the settings; no file storage or extra CSP sources.
- The browser caches the resolved branding for the next first paint.

## Consequences

A rebrand needs no rebuild of the server image. Branding is per installation (single-tenant). Translations still say
"Fathom" only in the "Powered by" line, which can be hidden.

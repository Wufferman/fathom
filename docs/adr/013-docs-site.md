# ADR-013: Documentation site with VitePress

Status: accepted (2026-12)

## Context

M12 asks for a documentation site. The Markdown in `docs/` is already the source of truth and reads well on GitHub.

## Decision

Build the site with VitePress straight from `docs/`, without moving or duplicating files. The Pages workflow
publishes it under `/<repo>/docs/` next to the in-browser demo. Plans and ADRs are included as they are.

## Consequences

The docs keep working on GitHub and on the site. VitePress is a development dependency only and is not shipped in
any image.

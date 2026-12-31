# ADR-004: wouter instead of TanStack Router

Status: accepted (2026-12)

Module pages are registered at runtime from enabled modules, which does not fit TanStack Router's generated,
type-safe route tree. wouter is tiny, supports runtime route lists, and offers hash-based location for the static
demo (GitHub Pages has no SPA fallback). Server mode uses normal paths with an SPA fallback in Fastify.

## Update (2026-12): our own

What we use of a router (patterns with `:names`, links, normal paths and paths after a `#`) is `packages/ui/src/router.tsx`,
under 200 lines, so wouter and its three dependencies went.

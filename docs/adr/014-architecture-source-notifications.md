# ADR-014: Inventory from an architecture source, NVD checks and notifications

Status: accepted (2026-12)

## Context

The CVE watch (ADR-008) only knew the components someone typed in or uploaded as an SBOM, so the list went stale
and nobody heard about new findings unless they opened the page. archlens already reads each service's code from
GitHub or Gitea. Server products (PostgreSQL, nginx) have no package identifier, so OSV.dev never matched them.

## Decision

- **Interchange is a standard SBOM.** archlens publishes `GET /api/landscapes/:id/sbom` (CycloneDX 1.6), built from
  lockfiles, image references and versioned technology tags; each component carries the archlens object it belongs
  to as properties. Fathom does not depend on the archlens model, and any tool that emits CycloneDX could take
  archlens's place.
- **Kernel service `sbomSource`.** The server provides `ArchlensSource` (`ARCHLENS_*`), the browser demo a fixed
  sample. `vulns.sync` reads outside the transaction and `vulns.applySbom` applies in one: components are matched by
  source, object and identity (purl or CPE without the version), so upgrades update in place and removals stop
  watching but keep the record. Assets are created for archlens objects (without an owner) when the assets module is
  on and the actor may write assets.
- **NVD for CPEs.** `NvdFeed` fetches all CVEs of a product once per round (`virtualMatchString` without a version)
  and matches version ranges locally, spaced to the public rate limit. `CombinedFeed` merges it with OSV. A
  component a feed did not answer for is not counted as checked, so a failed lookup never closes findings.
- **Kernel service `notifier`.** Modules describe what happened (`Notification`); the server sends it to a chat
  webhook (Slack, Teams workflow or generic JSON) and/or by SMTP (`apps/server/src/mail.ts`). The CVE watch notifies after the
  transaction, about new findings from a configurable severity, newly known-exploited ones and reopened ones.
- **Fields added to existing entities** are declared with `addedIn: "<migration>"`; the entity kit leaves them out
  of the first table and generates `addColumn` migrations, so upgrades and fresh installs end with the same schema.

## Consequences

The default deployment needs three variables for an inventory, checks and notifications that maintain themselves.
Products without a purl or CPE still need a manual check and are counted on the CVE watch page. The SBOM endpoint
uses archlens's instance token, so it lists names and versions of private repositories to whoever holds an archlens
token; it shows no code.

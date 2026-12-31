# Instructions for AI agents working on Fathom

## Atrium integration

Fathom integrates with Atrium (https://github.com/wufferman/atrium) through the contract in its docs/CONTRACT.md.
The integration lives in `apps/server/src/atrium.ts` and is described in `docs/ATRIUM.md`.

- When you add or rename a page, capability, event or role, update the manifest (`fathomManifest`) in the same change.
- Calls to other systems go through a capability lookup (@atrium/sdk), never a hard-coded URL, and must work when
  the capability is absent.
- A breaking change to an event's data needs a new major version ("@2"); keep sending "@1" until its consumers have
  moved.
- MCP tools are Fathom's read operations: keep operation summaries accurate, because Atrium shows them to every AI
  client as `fathom__<tool>`.
- Everything Atrium-related stays off unless ATRIUM_URL is set.
- Before finishing, run `npx @atrium/cli check <local URL>`.

## User interface

The same rules hold in Atrium, Fathom, archlens and Watchkeeper:

- One main button per page. Rarer actions go in a "⋯" menu, choices that belong together (exports, views) in one menu.
- A menu shows areas, and pages that belong together are tabs of each other.
- Mark the exception, not the rule: nothing that would repeat on nearly every row, no empty fields, no "all is well"
  more than once.
- Say it in words ("56 minutes over the allowed downtime"). Ids, codes and exact names go under a details fold.
- A status has one word and one colour everywhere: up is green, degraded amber, down red, paused or unknown grey.

# Atrium

[Atrium](https://github.com/wufferman/atrium) is a parent application that brings several self-hosted systems
together: one sign-in, one navigation, one notification centre and one MCP endpoint for AI clients. Fathom can be
one of them. Everything below stays off unless `ATRIUM_URL` is set; without it Fathom behaves as before.

## Trying it with Docker Compose

[`examples/atrium-stack`](../examples/atrium-stack/README.md) runs Atrium, Fathom and archlens together:
`./setup.sh`, then `docker compose up -d`, and open http://atrium.localhost:8080. Fathom and archlens join by
themselves; approve them in Atrium and give yourself roles. It also shows sign-in through your own identity provider.

## Connecting

1. In Atrium, an administrator creates a connect token for the system id `fathom` (Systems → Connect tokens).
2. Start Fathom with:

   ```sh
   PUBLIC_URL=https://fathom.example.com       # the URL people reach Fathom at
   ATRIUM_URL=https://atrium.example.com
   ATRIUM_CONNECT_TOKEN=atr_con_…               # proves Fathom consents to this Atrium; never sent anywhere
   ```

   Fathom registers itself when it starts. The administrator approves it in Atrium, and assigns Fathom roles to people.
   That is all: Fathom's client secret, for sign-in, inventory, notifications and events, follows from the connect
   token. (If the administrator creates a separate client secret on Fathom's page in Atrium, set it as
   `ATRIUM_CLIENT_SECRET`.)

Run Fathom and Atrium on subdomains of the same domain (`atrium.example.com`, `fathom.example.com`), so Fathom's
session cookie works inside Atrium's frame.

## What it does

|                 |                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pages           | Overview, Risks, Vulnerabilities, Documents and Tasks appear in Atrium's navigation. Only Atrium's origin may frame Fathom (`frame-ancestors`); `X-Frame-Options` is then left out, as it cannot name another origin.                                                                                                                                                                                                                                                      |
| Sign-in         | With no `OIDC_ISSUER` of its own, Fathom signs people in through Atrium. Atrium sends each person's Fathom roles; accounts are created on first sign-in (`OIDC_AUTO_PROVISION=false` turns that off). Password sign-in stays available for administrators.                                                                                                                                                                                                                 |
| Inventory       | Without `ARCHLENS_URL`, the CVE watch takes its components from every system that provides `inventory.sbom@1` in Atrium, such as archlens.                                                                                                                                                                                                                                                                                                                                 |
| Incidents       | Provides `incident.create@1` at `/api/atrium/incidents`: an uptime monitor such as Watchkeeper records an outage in the incident log (category availability, with the affected services, a timeline and a link back). Sending the same source again updates that incident: the timeline, the resolution and the postmortem (as lessons learned, if none were written). Nothing a person changed is undone. Needs the Incidents module; Fathom answers 409 while it is off. |
| Needs attention | What is overdue or has a deadline (vulnerabilities, NIS2 and CRA reports, tasks, reviews) is listed on Atrium's home page (`attention@1`), as far as the person may see it. More than two of a kind become one line.                                                                                                                                                                                                                                                       |
| Notifications   | Notifications about vulnerabilities also go to Atrium (`notify@1`), which delivers them to its notification centre and channels. `NOTIFY_*` and `SMTP_URL` keep working alongside.                                                                                                                                                                                                                                                                                         |
| Events          | Each new, newly exploited or reopened vulnerability is sent as `fathom.cve.matched@1`, for Atrium's automations and other systems. When archlens reports a changed landscape (`archlens.landscape.changed@1`), Fathom refreshes and checks the inventory within five minutes.                                                                                                                                                                                              |
| MCP             | `/mcp` offers AI clients, through Atrium's MCP gateway, four tools that read any kind of record: `list_records`, `get_record`, `search` and `report`. Tools run as the person asking, through their Fathom account (matched by e-mail) and with the roles Atrium gives them, and never change anything.                                                                                                                                                                    |

Atrium uses Fathom's own role ids (`admin`, `isms_manager`, `contributor`, `auditor`, `viewer`).

Atrium signs the tokens and events it sends Fathom with ML-DSA-65, which is quantum safe, and Fathom accepts nothing
else. That needs Node 24.7 or later (the image has it); on an older Node, Fathom stops at start-up when `ATRIUM_URL` is
set. See Atrium's
[QUANTUM-SAFETY.md](https://github.com/wufferman/atrium/blob/main/docs/QUANTUM-SAFETY.md).

## Settings

| Variable               | Meaning                                                                                                                    |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `ATRIUM_URL`           | Atrium's URL. Turns the integration on. https, or http for `localhost` and `*.localhost`.                                  |
| `ATRIUM_CONNECT_TOKEN` | The connect token from Atrium. Without it, Fathom does not register itself and does not answer Atrium's connect challenge. |
| `ATRIUM_CLIENT_SECRET` | Optional: a client secret created in Atrium. Without it, Fathom uses the one that follows from its connect token.          |
| `PUBLIC_URL`           | Required with `ATRIUM_URL`.                                                                                                |

## Checking it

```sh
docker run --rm ghcr.io/wufferman/atrium atrium check https://fathom.example.com --atrium-origin https://atrium.example.com
```

## The SDK

`@atrium/sdk` and `@atrium/contract` are not on npm yet. They are committed packed in `vendor/atrium/`, and
`pnpm-workspace.yaml` points `@atrium/contract` there. To update them, pack both in the Atrium repository
(`pnpm build`, then `pnpm pack` in `packages/contract` and `packages/sdk`), replace the files and run `pnpm install`.

# CVE watch: inventory, checks and notifications

The CVE watch module (Admin → Modules → _CVE watch_) keeps a list of the software you run, checks it every day
against public vulnerability data, gives every finding a fix-by date and tells the right people when something
needs action. It supports ISO/IEC 27001:2022 A.8.8 and shows a panel on that requirement.

It is built so that the low-effort setup is also the default one: connect an architecture source and a chat
channel once, and the list of components, the checks and the notifications keep themselves up to date.

## The low-effort setup

Three settings, and nothing to maintain by hand afterwards:

```bash
ARCHLENS_URL=https://archlens.example.com
ARCHLENS_TOKEN=…                                      # archlens MCP_TOKEN, ideally with MCP_TOKEN_ROLE=viewer
NOTIFY_WEBHOOK_URL=https://hooks.slack.com/services/… # or a Teams workflow URL, or any HTTPS endpoint
```

Then, once a day (`VULN_CHECK_INTERVAL_SEC`, and a minute after start):

1. **Inventory.** Fathom reads each archlens landscape's software inventory (`/api/landscapes/:id/sbom`, a
   CycloneDX SBOM). archlens builds it from the GitHub or Gitea code linked to each app and store: lockfiles
   (npm, pnpm, yarn, pip, Poetry, uv, Go, NuGet, Maven, Cargo, Composer, Bundler), base images in Dockerfiles, and
   images in compose and Kubernetes files, plus technology tags with a version in the model ("PostgreSQL 16.4").
   New components are added, upgraded ones are updated in place, and removed ones stop being watched (they stay
   for the record). Every app, store and system gets an **asset** in the asset register, without an owner: the
   dashboard asks someone to take it.
2. **Check.** Packages are checked against [OSV.dev](https://osv.dev); server products identified by CPE
   (PostgreSQL, MySQL, nginx, Node.js, Redis, …) against the [NVD](https://nvd.nist.gov). The CISA catalogue of
   known exploited vulnerabilities (KEV) marks what attackers already use and brings its due date forward.
3. **Notify.** New findings from _high_ upwards (setting _Notify about new vulnerabilities from this severity_), any
   finding that becomes known-exploited, and fixed ones that come back are sent to the webhook and, with SMTP,
   by e-mail to `NOTIFY_EMAIL_TO` and to each component's owner. Nothing is sent when nothing changed.

**Check now** on the CVE watch page runs the same round on demand.

Without archlens, components come from an SBOM upload (CycloneDX or SPDX JSON, e.g. from your build) or are entered
by hand; checks and notifications work the same way. The browser demo uses a built-in sample landscape.

### Setting up archlens

archlens needs to read the code: set `GITHUB_TOKEN` and/or `GITEA_URL` + `GITEA_TOKEN` there (a read-only bot
account is enough), and link each app or system to its repository folder (or let a pipeline suggest it). Apps that
are not linked to code still contribute their versioned technology tags. A landscape that archlens cannot read is
skipped for that round (and named in the log), so its components are not marked as gone. See
[archlens: Code from GitHub and Gitea](https://github.com/Wufferman/archlens/blob/main/docs/git-integration.md).

## What a person still decides

Automation finds and reminds; it does not decide. Someone with the _Owner_ of a component or asset still:

- **Triages each finding:** fix it (upgrade to the _Fixed in_ version), mark it _not affected_ (for example the
  vulnerable function is not used; a justification is required) or _accept the risk_ (justification required,
  goes to management review).
- **Gives new assets an owner and a classification** (A.5.9).
- **Decides whether something must be reported** to an authority, and then records the dates. Fathom shows the
  deadlines on the dashboard (see below).

## What the standards ask for, and where it is covered

| Requirement                                                                                                      | Covered by                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ISO/IEC 27001 A.8.8: obtain timely information about technical vulnerabilities, evaluate exposure, act on them   | Daily check, KEV flag, fix-by dates per severity, justification for _not affected_ and _risk accepted_, audit trail of every check                                          |
| ISO/IEC 27001 A.5.9: inventory of information and associated assets, with owners                                 | Assets created from archlens, "asset without owner" action                                                                                                                  |
| NIST CSF 2.0 ID.AM-02 (software inventory) and ID.RA-01 (vulnerabilities identified)                             | The component list and the checks                                                                                                                                           |
| NIS2 Art. 21(2)(e): vulnerability handling; Art. 23: early warning 24 h, notification 72 h, final report 1 month | CVE watch; incident fields and dashboard deadlines for all three reports                                                                                                    |
| EU Cyber Resilience Act Art. 14 (applies from 11 September 2026): report actively exploited vulnerabilities      | On a finding: _Report under the CRA_ and _Aware of active exploitation_; deadlines for the early warning (24 h), notification (72 h) and final report (14 days after a fix) |
| CRA Annex I part II, IEC 81001-5-1, FDA 524B: SBOM of your product and monitoring of its third-party components  | Import your product's SBOM (or link its repository in archlens); the same checks and notifications apply                                                                    |

The CRA applies to products with digital elements that you place on the EU market. Medical devices under the MDR or
IVDR are outside it (they follow MDCG 2019-16 and IEC 81001-5-1 instead), but other software you supply, such as a
companion app or a service tool that is not itself a device, may be in scope.

The default fix-by times (critical 7 days, high 30, medium 90, low 180) are common practice, not a requirement of
any of these standards; change them under Admin → Modules → CVE watch.

## Configuration

| Variable                  | Default       | Meaning                                                                                                    |
| ------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------- |
| `VULN_FEED`               | `osv`         | `osv` (OSV.dev + CISA KEV, plus the NVD for CPEs), `demo` (offline sample), `off`                          |
| `VULN_CHECK_INTERVAL_SEC` | `86400`       | Time between rounds (minimum 3600)                                                                         |
| `VULN_NVD`                | `true`        | Check components with a CPE against the NVD                                                                |
| `NVD_API_KEY`             | —             | Optional [NVD API key](https://nvd.nist.gov/developers/request-an-api-key): faster checks of many products |
| `ARCHLENS_URL`            | —             | archlens server to take the inventory from (https)                                                         |
| `ARCHLENS_TOKEN`          | —             | Bearer token for it (archlens `MCP_TOKEN`)                                                                 |
| `ARCHLENS_LANDSCAPES`     | all           | Comma-separated landscape names or ids to import                                                           |
| `ARCHLENS_ALLOW_HTTP`     | `false`       | Allow `http://` for archlens on a private network (e.g. the same compose project)                          |
| `NOTIFY_WEBHOOK_URL`      | —             | Chat webhook (https): Slack, Mattermost, Discord, Microsoft Teams workflow, or any endpoint                |
| `NOTIFY_WEBHOOK_FORMAT`   | from the host | `slack`, `teams` or `generic` (JSON with `title`, `severity`, `lines`, `url`)                              |
| `SMTP_URL`                | —             | `smtp://user:password@host:587` or `smtps://…:465`                                                         |
| `NOTIFY_EMAIL_FROM`       | —             | Sender address (required with `SMTP_URL`)                                                                  |
| `NOTIFY_EMAIL_TO`         | —             | Comma-separated addresses that receive every notification; component owners are added per message          |
| `PUBLIC_URL`              | —             | Needed for links in notifications                                                                          |

The mail server can also be set in the browser, see [Mail](DEPLOYMENT.md#mail).

Only fixed hosts are contacted (`api.osv.dev`, `www.cisa.gov`, `services.nvd.nist.gov`, and the configured archlens
and webhook), over HTTPS and without following redirects. Only component names, versions and identifiers leave the
installation, never findings or other ISMS data, except in the notifications you configure.

## Limits

- OSV.dev covers open-source packages; the NVD covers products with a CPE. Commercial products without either are
  listed under _cannot be checked automatically_ on the CVE watch page; check those through the vendor.
- archlens reports image tags as written. `postgres:16` or `latest` is not a precise version, so it cannot be
  matched to vulnerabilities: pin versions (`postgres:16.4`) to get them checked.
- The NVD match uses the vulnerable version ranges of each CVE and ignores platform conditions ("only on Windows"),
  so it may report a few findings that do not apply: mark them _not affected_ with the reason.

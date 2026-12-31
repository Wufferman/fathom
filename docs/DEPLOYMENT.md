# Deployment

## Docker Compose

```bash
cp .env.example .env
```

Edit `.env` (passwords, `COOKIE_SECURE=true` behind HTTPS), then pick one database profile:

```bash
docker compose --profile sqlite up -d
```

```bash
docker compose --profile postgres up -d
```

```bash
docker compose --profile mysql up -d
```

Optional profiles: `preview` (Gotenberg for Office → PDF previews) and `connector` (QMS gateway; copy
`docker/gateway.example.json` or `docker/gateway.seeddms.example.json` to `docker/gateway.json` first and set
`GATEWAY_URL=http://connector-gateway:8090`, `GATEWAY_TOKEN`, `GATEWAY_HMAC_SECRET`, `WEBHOOK_SECRET`).

Open http://localhost:8080. The first visit offers to create the administrator; the setup wizard follows.

Verify the audit chain at any time (service name depends on the profile):

```bash
docker compose exec fathom-postgres node dist/cli.js verify-audit
```

Back up the database volume (or `/data` for SQLite). Run behind a TLS-terminating reverse proxy and set
`COOKIE_SECURE=true`. A proxy on a private address (another container, the same network) is believed about who is
calling; for one on a public address, set `TRUST_PROXY` to that address.

## Server configuration

| Variable                                                               | Default                                  |                                                                                                                        |
| ---------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `DB_URL`                                                               | `sqlite:./.data/fathom.db`               | `sqlite:<path>`, `postgres://…`, `mysql://…`                                                                           |
| `BACKUP_HOUR`, `BACKUP_KEEP`, `BACKUP_DIR`                             | `2`, `7`, `backups` next to the database | SQLite is backed up every night at this hour (server time; `off` to stop), see [Backups](#backups)                     |
| `PORT` / `HOST`                                                        | `8080` / `0.0.0.0`                       |                                                                                                                        |
| `AUTO_MIGRATE`                                                         | `true`                                   | Run migrations at start                                                                                                |
| `SEED_DEMO`                                                            | `false`                                  | Seed Demo Audiometrics ApS into an empty database                                                                      |
| `STATIC_DIR`                                                           | —                                        | Directory of the built SPA to serve                                                                                    |
| `COOKIE_SECURE`                                                        | `true` in production                     | Secure session cookies                                                                                                 |
| `TRUST_PROXY`                                                          | private networks                         | Proxies believed about a caller's address: their addresses, `false`, or `true` if the proxy replaces `X-Forwarded-For` |
| `GATEWAY_URL`, `GATEWAY_TOKEN`, `GATEWAY_HMAC_SECRET`                  | —                                        | Connector gateway                                                                                                      |
| `GATEWAY_ALLOWED_HOSTS`                                                | host of `GATEWAY_URL`                    | Outbound allowlist for the gateway URL                                                                                 |
| `WEBHOOK_SECRET`                                                       | —                                        | Verifies change events from the gateway                                                                                |
| `DEMO_CONNECTOR`                                                       | `false`                                  | Built-in mock QMS for evaluation                                                                                       |
| `REFRESH_INTERVAL_SEC`                                                 | `900`                                    | Reference refresh interval                                                                                             |
| `VULN_FEED`                                                            | `osv`                                    | CVE watch feed: `osv`, `demo`, `off`                                                                                   |
| `VULN_CHECK_INTERVAL_SEC`                                              | `86400`                                  | CVE check interval (minimum 3600)                                                                                      |
| `ARCHLENS_URL`, `ARCHLENS_TOKEN`                                       | —                                        | Take the component inventory from archlens                                                                             |
| `NOTIFY_WEBHOOK_URL`, `SMTP_URL`                                       | —                                        | Where notifications about new findings go                                                                              |
| `PUBLIC_URL`                                                           | —                                        | External URL users open; required for SSO                                                                              |
| `SECRET_KEY`                                                           | —                                        | Encrypts the mail password saved in the browser; at least 32 characters (`openssl rand -hex 32`)                       |
| `ATRIUM_URL`, `ATRIUM_CONNECT_TOKEN` (`ATRIUM_CLIENT_SECRET` optional) | —                                        | Join an Atrium ([ATRIUM.md](ATRIUM.md))                                                                                |

The CVE watch variables (archlens, NVD, webhook and e-mail) are described in [CVE watch](VULNERABILITIES.md).
Single sign-on (`OIDC_*`) and branding (`BRAND_*`) variables are listed in [Authentication](AUTHENTICATION.md) and
[White-labelling](WHITE-LABELLING.md).

## Mail

Set the mail server up in **Admin → Mail**: server, encryption, sign-in, sender, who always gets notifications, and the
address that links in mails start with. A button sends a test to yourself. It takes effect at once, without a restart.

`SMTP_URL`, `NOTIFY_EMAIL_FROM`, `NOTIFY_EMAIL_TO` and `PUBLIC_URL` still work and apply until something is saved in
the browser; "Use the server's own settings" goes back to them. Sign-in through another system needs `PUBLIC_URL`
in the environment either way.

The password is never shown again, logged or exported. Set `SECRET_KEY` to store it encrypted: without it the password
is in the database, and in the nightly copies of it, as it was typed. When `SECRET_KEY` changes, type the password again.
Changing the server, port, encryption or username also asks for it again, so that it only goes where it was meant to.

## Backups

Backups take only the space of what changed since the earlier ones: each night is a list
(`fathom-nightly-2026-12-31.db.list`) of pieces in `fathom-pieces`, and unchanged pieces are shared. Copy the whole
folder when you copy backups elsewhere. To restore a night, put it together in the backups folder:

```bash
xargs cat < fathom-nightly-2026-12-31.db.list | gunzip > restored.db
```

Then stop the server, put `restored.db` in place of `fathom.db`, remove `fathom.db-wal` and `fathom.db-shm` if they are there, make
sure the file belongs to the user the server runs as, and start it again.

PostgreSQL and MySQL have backups of their own (`pg_dump`, `mysqldump`).

## Static demo (GitHub Pages)

`.github/workflows/pages.yml` builds `pnpm --filter @fathom/web run build:local` with `VITE_BASE=/<repo>/` and
publishes `apps/web/dist`. Enable Pages with source _GitHub Actions_ in the repository settings. The demo stores data
in the visitor's IndexedDB; the _Reset demo_ button in the demo banner restores the seed.

## Releases

Pushing a `v*` tag runs `.github/workflows/release.yml`: multi-arch images for the server and gateway are pushed to
GHCR. Each image is signed with cosign (keyless, GitHub OIDC) and carries a CycloneDX SBOM attestation and a SLSA
build-provenance attestation. A GitHub release is created from `CHANGELOG.md` with the SBOMs attached.

### Verifying release images

Replace `OWNER` with the lower-case repository owner, `OWNER/REPO` with the repository and `TAG` with the release tag.

```bash
cosign verify ghcr.io/OWNER/fathom:TAG --certificate-identity-regexp '^https://github.com/OWNER/REPO/\.github/workflows/release\.yml@refs/tags/' --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

```bash
cosign verify-attestation --type cyclonedx ghcr.io/OWNER/fathom:TAG --certificate-identity-regexp '^https://github.com/OWNER/REPO/\.github/workflows/release\.yml@refs/tags/' --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

```bash
gh attestation verify oci://ghcr.io/OWNER/fathom:TAG --repo OWNER/REPO
```

The same commands work for the gateway image `ghcr.io/OWNER/fathom-gateway`.

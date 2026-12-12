# ADR-007: Dockerfile at the repository root

Status: accepted (2026-12)

One multi-stage `Dockerfile` at the repository root builds both images (targets `server` and `gateway`) from a shared
`deps`/`build` stage, so the pnpm workspace is installed once. Compose files and example configuration live in the
root `docker-compose.yml` and `docker/`. Images run as uid 10001 with a read-only root filesystem.

Compose interpolates variables of every service, including services of inactive profiles, so optional variables use
`${VAR:-}` defaults rather than `${VAR:?}`; the applications validate their own configuration at start (for example
the gateway refuses tokens shorter than 16 characters). The MySQL connection URL sets `allowPublicKeyRetrieval=true`
because MySQL 8.4's default `caching_sha2_password` needs it over the unencrypted container network.

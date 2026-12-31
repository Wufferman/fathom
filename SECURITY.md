# Security policy

## Reporting a vulnerability

Please report suspected vulnerabilities privately through GitHub's "Report a vulnerability" (security advisories) on
this repository. Do not open public issues for security problems. We aim to acknowledge reports within 5 working days.

## Supported versions

Only the latest release receives security fixes while the project is pre-1.0.

## Security design (summary)

- Passwords: argon2id (19 MiB, t=2, p=1). Sessions: random tokens stored as SHA-256 hashes, httpOnly + SameSite=Lax
  cookies (`Secure` and the `__Host-` prefix when `COOKIE_SECURE=true`), 12-hour lifetime, revoked on password change,
  deactivation or a two-step verification reset.
- Two-step verification: optional TOTP (RFC 6238) per user with replay protection and hashed single-use recovery
  codes. Failed sign-ins are audited with the reason; unknown accounts take the same time as wrong passwords.
- Single sign-on: OpenID Connect authorization code flow with PKCE, state and nonce; accounts are linked by issuer and
  subject, first-time e-mail linking needs a verified e-mail. See `docs/AUTHENTICATION.md`.
- CSRF: per-session token required in `X-CSRF-Token` for every state-changing request.
- Authorisation: role-based permissions enforced in the service layer for every operation, not only in the UI.
- Login and bootstrap are rate limited. The bootstrap endpoint only works while no user exists.
- Audit log: append-only, SHA-256 hash chain over canonical JSON; `node dist/cli.js verify-audit` detects tampering.
- HTTP: strict Content-Security-Policy (no inline scripts, `frame-ancestors 'none'`),
  `upgrade-insecure-requests` when served over HTTPS, `X-Frame-Options: DENY`, nosniff, `Referrer-Policy: no-referrer`,
  COOP/CORP, a restrictive Permissions-Policy and `Cache-Control: no-store` on the API. The review is in
  `docs/SECURITY-HEADERS.md`. External document content is streamed with `Content-Security-Policy: sandbox` and never
  stored.
- Document preview: DOCX HTML is sanitised (DOMPurify) and rendered in an iframe with an empty `sandbox` attribute and
  `default-src 'none'`; spreadsheets are shown read-only and formulas are never evaluated.
- Outbound requests: the server only calls the configured connector gateway (host allowlist `GATEWAY_ALLOWED_HOSTS`)
  and, when CVE watch is enabled, the fixed hosts `api.osv.dev` and `www.cisa.gov` (HTTPS only, no redirects).
- Gateway: bearer token (≥ 16 characters) plus optional HMAC request signing with timestamp skew check; SeedDMS
  folder and document allowlists; webhook pushes to the ISMS are HMAC-signed.
- Container: non-root user (uid 10001), read-only root filesystem in Compose, `no-new-privileges`, all capabilities dropped.
- Supply chain: release images are signed with cosign (keyless) and carry CycloneDX SBOM and SLSA provenance
  attestations; Dependabot watches npm, Docker and Actions dependencies. Verification commands are in
  `docs/DEPLOYMENT.md`.

## Dependencies

Every package in the image is code somebody else can change, so there are as few as possible. What Node has built in
(SQLite, Argon2id) or takes little code (cookies, security headers, rate limits, serving files, sending mail, Excel files, QR codes, moving between pages) is not taken from a
package. Kept are the parts where a mistake of our own would be worse than the dependency: signing in and tokens (jose), the drivers for PostgreSQL and MySQL, showing PDF and Word files, cleaning HTML (DOMPurify), and the frameworks (Fastify, React).

The server is one bundle: its image has no `node_modules`, and building it installs nothing that is not in the lockfile.

For those that remain:

- `pnpm-lock.yaml` fixes the exact version and hash of every package, in development, CI and the Docker image, and
  `packageManager` in `package.json` the hash of pnpm itself.
- A release is not installed until it is a week old (`minimumReleaseAge`): hijacked ones are mostly found within days.
  For an urgent security fix, list the package under `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`.
- pnpm refuses a release with weaker proof of who published it than earlier ones (`trustPolicy`), dependencies from git
  or a web address (`blockExoticSubdeps`), and install scripts of packages not listed in `onlyBuiltDependencies`.
- GitHub Actions are fixed to a commit and Docker base images to a digest. Dependabot proposes the updates.

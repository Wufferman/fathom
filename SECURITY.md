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
- HTTP: strict Content-Security-Policy (no inline scripts, `frame-ancestors 'none'`), HSTS and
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

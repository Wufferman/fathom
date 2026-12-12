# ADR-010: Single sign-on with OpenID Connect

Status: accepted (2026-12)

## Context

Organisations want to sign in with their existing identity provider. SAML is still common, but every major provider
also speaks OIDC.

## Decision

- One OIDC provider per installation, configured by environment variables (`OIDC_*`), using `openid-client` with the
  authorization code flow, PKCE, `state` and `nonce`. The flow values are kept in a short-lived httpOnly cookie scoped
  to the callback path, so the server stays stateless.
- Accounts are matched by a hash of issuer and subject; first-time linking by e-mail requires `email_verified`. An
  account already linked to a different subject is never re-linked.
- Provisioning is opt-in (`OIDC_AUTO_PROVISION`), with a default role and an optional claim-to-role map that keeps
  roles in sync on each sign-in. Domain allowlist optional.
- `PUBLIC_URL` is required so the redirect URI never depends on request headers.
- No SAML, no per-organisation providers (single-tenant).

## Consequences

The sign-in page shows a provider button when OIDC is configured. Password sign-in remains for break-glass accounts.
Tests use a small in-repository mock identity provider (`apps/server/test/support/mock-idp.ts`), also used by the
end-to-end suite.

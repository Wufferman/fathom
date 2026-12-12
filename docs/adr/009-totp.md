# ADR-009: Two-step verification with TOTP

Status: accepted (2026-12)

## Context

M12 asks for a second factor. It has to work for self-hosted installations without an SMS or e-mail provider, and in
air-gapped networks.

## Decision

- Use TOTP (RFC 6238: HMAC-SHA1, 6 digits, 30-second step, ±1 step), implemented in `@fathom/core` over WebCrypto, so
  there is no extra dependency. Codes are compared in constant time.
- Store the secret on the user row (`totp_secret`) and the last accepted step (`totp_last_step`) to refuse replays.
  The secret is not encrypted at rest; protecting the database is the deployment's job, as with session hashes.
- Ten recovery codes, stored as SHA-256 hashes and removed on use.
- Login is one request with an optional `code`; a correct password without a code answers `mfa_required`, so there
  is no half-authenticated session state.
- No WebAuthn yet: it needs a stable origin and more UI. It can be added beside TOTP later.

## Consequences

Users of SSO rely on the identity provider's second factor. Losing the device and the recovery codes needs an
administrator reset, which is audited and ends the user's sessions.

# Authentication

Fathom signs users in with a password, optionally followed by a time-based one-time code, or through an OpenID
Connect identity provider (single sign-on). The in-browser demo has no sign-in.

## Passwords

Passwords are hashed with argon2id. Sessions last 12 hours and end when the password changes, the account is
deactivated or an administrator resets the user's two-step verification. Login is rate limited per IP address and
every failed attempt is written to the audit log (`auth.login_failed`, with the reason `password` or `mfa`).

## Two-step verification (TOTP)

Each user can turn it on under **Profile → Two-step verification**:

1. Confirm the password. Fathom shows a QR code and the secret for an authenticator app (RFC 6238, SHA-1, 6 digits,
   30 seconds; the issuer shown in the app is the product name from [branding](WHITE-LABELLING.md)).
2. Enter a code from the app. Fathom then shows ten single-use recovery codes once. Download or print them.

When signing in, a code from the app or an unused recovery code is asked for after the password. A code is accepted
within ±30 seconds and only once. Recovery codes are stored as SHA-256 hashes; generating new ones invalidates the old
ones.

Administrators see which users have two-step verification under **Admin → Users** and can reset it for a user who
has lost the device. The reset also ends that user's sessions and is audited.

## Single sign-on (OpenID Connect)

Fathom is a confidential or public OIDC client using the authorization code flow with PKCE, `state` and `nonce`.
Register a client at the identity provider (Entra ID, Okta, Keycloak, Google Workspace, Authentik, …) with the
redirect URI

```text
https://<PUBLIC_URL>/api/auth/oidc/callback
```

and set:

| Variable                   | Default                | Meaning                                                                               |
| -------------------------- | ---------------------- | ------------------------------------------------------------------------------------- |
| `PUBLIC_URL`               | —                      | External URL users open, e.g. `https://isms.example.com` (required)                   |
| `OIDC_ISSUER`              | —                      | Issuer URL; discovery is read from `/.well-known/openid-configuration`. Must be https |
| `OIDC_CLIENT_ID`           | —                      | Client ID                                                                             |
| `OIDC_CLIENT_SECRET`       | —                      | Client secret; leave unset for a public client                                        |
| `OIDC_SCOPES`              | `openid email profile` | Requested scopes (add e.g. `groups` when roles come from a claim)                     |
| `OIDC_LABEL`               | `Single sign-on`       | Text on the sign-in button                                                            |
| `OIDC_AUTO_PROVISION`      | `false`                | Create an account on first sign-in                                                    |
| `OIDC_DEFAULT_ROLE`        | `viewer`               | Role for provisioned accounts when no mapped role applies                             |
| `OIDC_ROLE_CLAIM`          | —                      | Claim holding groups or roles, e.g. `groups`                                          |
| `OIDC_ROLE_MAP`            | —                      | `value=role,value=role`, e.g. `isms-admins=admin,auditors=auditor`                    |
| `OIDC_ALLOWED_DOMAINS`     | any                    | Comma-separated email domains allowed to sign in                                      |
| `OIDC_ALLOW_INSECURE_HTTP` | `false`                | Allow an `http://localhost` issuer (development only)                                 |

Roles are `admin`, `isms_manager`, `contributor`, `auditor` and `viewer`.

How a sign-in is matched to an account:

- A user who signed in before is found by their identity-provider subject (stored as a hash of issuer and `sub`).
- Otherwise the provider must report a **verified** email. If an account with that email exists and is not yet linked
  to another subject, it is linked. If it is already linked to a different subject, sign-in is refused.
- Otherwise, with `OIDC_AUTO_PROVISION=true`, an account is created with the mapped roles or the default role;
  without it, sign-in is refused and an administrator must create the account first.
- When `OIDC_ROLE_CLAIM` maps to at least one role, the user's roles follow the identity provider on every sign-in.

Second-factor policy for SSO users belongs to the identity provider; Fathom does not ask for its own TOTP code after an
OIDC sign-in. Password sign-in stays available for accounts that have a password, so an administrator can still sign
in if the provider is down. Every SSO sign-in and refusal is audited.

# ADR-006: CSRF protection

Status: accepted (2026-12)

Sessions use an httpOnly, SameSite=Lax cookie. Each session also has a random CSRF token, returned by login and by
`GET /api/auth/csrf`, kept in sessionStorage by the SPA and sent as `X-CSRF-Token` on every non-GET request. The server
compares it with the session's token. This is the synchronizer-token pattern; SameSite=Lax is defence in depth.
Login and bootstrap are exempt (no session yet) but are rate limited.

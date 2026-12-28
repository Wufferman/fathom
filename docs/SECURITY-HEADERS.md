# HTTP security headers review

Reviewed for M12 (2026-12). Applies to the server (`apps/server/src/app.ts`); tests in
`apps/server/test/headers.test.ts`, and `e2e/server.spec.ts` checks in a browser that no page or document preview
produces a CSP violation or console error.

| Header                                            | Value                                                                                                                                                                                                                                                                                                                                                                                                                | Why                                                                                                                                                                                                      |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Content-Security-Policy`                         | `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self' blob:; media-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` (+ `upgrade-insecure-requests` with HTTPS) | No inline or third-party script. `wasm-unsafe-eval` allows WebAssembly compilation (SQLite WASM in the demo build) without allowing `eval`.                                                              |
| `Strict-Transport-Security`                       | Not sent                                                                                                                                                                                                                                                                                                                                                                                                             | HTTPS is the reverse proxy's decision. HSTS from the app pins the host in every browser, so a host that later serves plain http or another port becomes unreachable; set it in the proxy if you want it. |
| `X-Frame-Options`                                 | `DENY`                                                                                                                                                                                                                                                                                                                                                                                                               | Same intent as `frame-ancestors 'none'` for old browsers (was `SAMEORIGIN`, inconsistent).                                                                                                               |
| `Permissions-Policy`                              | camera, microphone, geolocation, USB, serial, HID, payment and sensors disabled; fullscreen and WebAuthn self only                                                                                                                                                                                                                                                                                                   | The application uses none of them; reduces impact of an injection.                                                                                                                                       |
| `Referrer-Policy`                                 | `no-referrer`                                                                                                                                                                                                                                                                                                                                                                                                        | Record IDs in URLs never leak to linked sites (e.g. CVE references).                                                                                                                                     |
| `Cross-Origin-Opener-Policy` / `-Resource-Policy` | `same-origin`                                                                                                                                                                                                                                                                                                                                                                                                        | Isolates the browsing context and resources from other origins.                                                                                                                                          |
| `X-Content-Type-Options`                          | `nosniff`                                                                                                                                                                                                                                                                                                                                                                                                            |                                                                                                                                                                                                          |
| `Cache-Control`                                   | `no-store` on `/api/*`; `no-cache` on the HTML shell; `immutable` on hashed `/assets/*`                                                                                                                                                                                                                                                                                                                              | ISMS data is not kept in shared or disk caches; new releases are picked up immediately.                                                                                                                  |

Other findings fixed in the same review:

- **`upgrade-insecure-requests` was always sent.** On a plain-HTTP evaluation install reached by a LAN host name,
  browsers would rewrite every asset to HTTPS and the app would not load. It is now sent only with `COOKIE_SECURE=true`.
- **The inline theme script in `index.html` was blocked by our own CSP** (dark mode flashed light on load). Moved to
  `/theme-init.js`.
- **Missing static files returned the SPA shell with status 200.** Paths with a file extension now return 404; only
  application routes fall back to `index.html`.
- **Session cookie:** named `__Host-fathom_session` when `COOKIE_SECURE=true`, which browsers only accept with
  `Secure`, `Path=/` and no `Domain` — it cannot be set or overwritten by a sibling subdomain.
- **Failed sign-ins were not audited**: the audit entry was written inside the login transaction and rolled back by
  the error. Failed password, second-factor and single-sign-on attempts are now recorded (`auth.login_failed`).
- **User enumeration by timing:** unknown email addresses now cost one password-hash verification, like known ones.

Accepted:

- `style-src 'unsafe-inline'`: React `style` attributes and the DOCX renderer's generated styles need it. Scripts
  remain strictly self-hosted, which is what prevents script injection.
- No `Cross-Origin-Embedder-Policy`: `require-corp` would break `blob:` document previews in some browsers and is only
  needed for `SharedArrayBuffer`, which the application does not use.
- Document content streamed from a QMS (`/api/connectors/.../content`) carries its own
  `Content-Security-Policy: default-src 'none'; sandbox` and `Content-Disposition: inline` with `nosniff`.

The in-browser demo on GitHub Pages cannot set response headers; it is a static, data-in-your-browser demo with no
server-side secrets.

With `ATRIUM_URL` set ([ATRIUM.md](ATRIUM.md)), `frame-ancestors` is `'self' <Atrium's origin>` and `X-Frame-Options`
is not sent, because it cannot allow another origin and browsers ignore it when `frame-ancestors` is present.

# White-labelling

Fathom can carry another product name, colour scheme and logo without code changes. Branding applies to the sign-in
page, the application shell, the browser tab (title, favicon, theme colour), authenticator apps (TOTP issuer) and
exported spreadsheets.

## What can be changed

| Setting        | Notes                                                                                          |
| -------------- | ---------------------------------------------------------------------------------------------- |
| Name           | Up to 40 characters                                                                            |
| Tagline        | Up to 80 characters, shown on the sign-in page                                                 |
| Accent colour  | One hex colour; an 11-shade scale (50–950) is generated in OKLCH and the colour itself is kept |
| Logo           | PNG, SVG, JPEG or WebP, up to 256 KB, shown 28 px high; also used as the favicon               |
| Dark-mode logo | Optional variant shown in the dark theme                                                       |
| Powered by     | When the name is not Fathom, the sign-in page says "Powered by Fathom" unless this is hidden   |

The admin page shows the contrast of white text on the generated button colour and warns below the WCAG AA minimum
of 4.5:1. Pick a darker accent if it does.

## Where to set it

**In the application:** Admin → Branding (permission `admin.org`). Changes are audited (`branding.update`,
`branding.reset`; logos are recorded only as "(image)"). _Reset to default_ returns to the installation defaults.

**For the whole installation (server):** environment variables provide the defaults that the admin page starts from.

| Variable                | Example                 |
| ----------------------- | ----------------------- |
| `BRAND_NAME`            | `Northwind Trust`       |
| `BRAND_TAGLINE`         | `Compliance workspace`  |
| `BRAND_ACCENT`          | `#1d4ed8`               |
| `BRAND_LOGO_FILE`       | `/config/logo.svg`      |
| `BRAND_LOGO_DARK_FILE`  | `/config/logo-dark.svg` |
| `BRAND_HIDE_POWERED_BY` | `true`                  |
| `BRAND_LOCKED`          | `true`                  |

With `BRAND_LOCKED=true` the admin page is read-only and the installation values always apply, which suits hosting
providers that brand every tenant the same way. Invalid values stop the server at start-up with a clear message.

Mount logo files read-only, for example in Compose:

```yaml
services:
  fathom-postgres:
    environment:
      BRAND_NAME: Northwind Trust
      BRAND_ACCENT: "#1d4ed8"
      BRAND_LOGO_FILE: /config/logo.svg
    volumes:
      - ./branding:/config:ro
```

**For the in-browser demo or a static build:** set `VITE_BRAND_NAME`, `VITE_BRAND_TAGLINE`, `VITE_BRAND_ACCENT` and
`VITE_BRAND_LOGO_FILE` when running `pnpm --filter @fathom/web run build:local`. The name is also written into
`index.html`, so the very first paint already shows it.

## How it works

`branding.get` is a public operation (the sign-in page needs it). The browser applies the palette as CSS variables
(`--color-accent-50` … `--color-accent-950`), which every component uses, and caches the result in local storage so
that the next visit paints with the right colours and title before any request completes. Logos are stored as data
URLs, which the Content-Security-Policy already allows for images; SVG logos are shown with `<img>`, so scripts inside
them never run.

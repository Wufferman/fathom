# Contributing

1. Use Node 24.7 or later and pnpm 10. Run `pnpm install`.
2. Before opening a pull request run `pnpm run lint`, `pnpm run typecheck`, `pnpm run test` and, for UI changes,
   `pnpm run e2e`.
   To try mail without sending any, run `pnpm --filter @fathom/server exec tsx test/support/mailbox.ts`: a mail server
   on `localhost:4177` (user `isms`, password `s3cret`, its own certificate) that delivers nothing and lists what it got
   on <http://localhost:4178>.
3. Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:` …) and keep commits small.
4. Record notable design decisions as an ADR in `docs/adr` and user-visible changes in `CHANGELOG.md`.
5. **Never commit standard text.** ISO/IEC packs are structure only (identifiers, hierarchy, paraphrased titles of at
   most 8 words). `pnpm run lint:packs` enforces this; do not add licensed wording to packs, tests, fixtures or the demo.
6. New UI strings need English and Danish entries (`apps/web/src/locales`); the Danish file is type-checked against English.

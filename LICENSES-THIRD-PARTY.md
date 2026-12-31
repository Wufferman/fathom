# Third-party licenses

Fathom is licensed under Apache-2.0 (see LICENSE). It depends on the open-source packages listed below
(production dependency tree of all workspace packages, generated with `node scripts/third-party-licenses.mjs`).
Full license texts are included in each package's distribution.

No copyleft (GPL/AGPL) package is used under a copyleft-only license. MPL-2.0 components are build-time only.

## Summary

| License                   | Packages |
| ------------------------- | -------- |
| Apache-2.0                | 6        |
| MIT                       | 92       |
| (MPL-2.0 OR Apache-2.0)   | 1        |
| BSD-3-Clause              | 3        |
| ISC                       | 6        |
| (MIT OR GPL-3.0-or-later) | 1        |
| (MIT AND Zlib)            | 1        |

## Packages

| Package                               | Version(s)       | License                   | Note                                                  |
| ------------------------------------- | ---------------- | ------------------------- | ----------------------------------------------------- |
| @atrium/contract                      | 0.4.0            | Apache-2.0                |                                                       |
| @atrium/sdk                           | 0.4.0            | Apache-2.0                |                                                       |
| @fastify/ajv-compiler                 | 4.0.9            | MIT                       |                                                       |
| @fastify/deepmerge                    | 3.2.4            | MIT                       |                                                       |
| @fastify/error                        | 4.3.0            | MIT                       |                                                       |
| @fastify/fast-json-stringify-compiler | 5.2.0            | MIT                       |                                                       |
| @fastify/forwarded                    | 3.1.2            | MIT                       |                                                       |
| @fastify/merge-json-schemas           | 0.2.2            | MIT                       |                                                       |
| @fastify/proxy-addr                   | 5.1.3            | MIT                       |                                                       |
| @napi-rs/canvas                       | 1.2.1            | MIT                       |                                                       |
| @napi-rs/canvas-linux-x64-gnu         | 1.2.1            | MIT                       |                                                       |
| @pinojs/redact                        | 0.4.0            | MIT                       |                                                       |
| @tanstack/query-core                  | 5.108.9          | MIT                       |                                                       |
| @tanstack/react-query                 | 5.108.9          | MIT                       |                                                       |
| @types/node                           | 24.19.5, 26.6.12 | MIT                       |                                                       |
| @types/react                          | 19.3.4           | MIT                       |                                                       |
| @types/trusted-types                  | 2.0.7            | MIT                       |                                                       |
| abstract-logging                      | 2.0.1            | MIT                       |                                                       |
| ajv                                   | 8.20.0           | MIT                       |                                                       |
| ajv-formats                           | 3.0.1            | MIT                       |                                                       |
| atomic-sleep                          | 1.0.0            | MIT                       |                                                       |
| avvio                                 | 9.3.1            | MIT                       |                                                       |
| aws-ssl-profiles                      | 1.1.2            | MIT                       |                                                       |
| cookie                                | 2.0.2            | MIT                       |                                                       |
| core-util-is                          | 1.0.3            | MIT                       |                                                       |
| csstype                               | 3.2.4            | MIT                       |                                                       |
| dequal                                | 2.0.3            | MIT                       |                                                       |
| docx-preview                          | 0.3.7            | Apache-2.0                |                                                       |
| dompurify                             | 3.5.2            | (MPL-2.0 OR Apache-2.0)   | Used under the Apache-2.0 option of its dual license. |
| fast-decode-uri-component             | 1.0.1            | MIT                       |                                                       |
| fast-deep-equal                       | 3.1.3            | MIT                       |                                                       |
| fast-json-stringify                   | 7.4.2            | MIT                       |                                                       |
| fast-querystring                      | 1.1.2            | MIT                       |                                                       |
| fast-uri                              | 3.1.9, 4.2.4     | BSD-3-Clause              |                                                       |
| fastify                               | 5.12.10          | MIT                       |                                                       |
| fastq                                 | 1.20.5           | ISC                       |                                                       |
| find-my-way                           | 9.11.0           | MIT                       |                                                       |
| generate-function                     | 2.3.1            | MIT                       |                                                       |
| html-parse-stringify                  | 4.0.1            | MIT                       |                                                       |
| i18next                               | 27.2.16          | MIT                       |                                                       |
| iconv-lite                            | 0.7.3            | MIT                       |                                                       |
| immediate                             | 3.0.6            | MIT                       |                                                       |
| inherits                              | 2.0.4            | ISC                       |                                                       |
| ipaddr.js                             | 2.5.0            | MIT                       |                                                       |
| is-property                           | 1.0.2            | MIT                       |                                                       |
| isarray                               | 1.0.0            | MIT                       |                                                       |
| jose                                  | 6.3.1            | MIT                       |                                                       |
| json-schema-ref-resolver              | 3.0.1            | MIT                       |                                                       |
| json-schema-traverse                  | 1.0.0            | MIT                       |                                                       |
| jszip                                 | 3.10.2           | (MIT OR GPL-3.0-or-later) | Used under the MIT option of its dual license.        |
| kysely                                | 0.29.10          | MIT                       |                                                       |
| lie                                   | 3.3.0            | MIT                       |                                                       |
| light-my-request                      | 6.8.4            | BSD-3-Clause              |                                                       |
| long                                  | 5.3.2            | Apache-2.0                |                                                       |
| lru.min                               | 1.1.5            | MIT                       |                                                       |
| mysql2                                | 3.27.0           | MIT                       |                                                       |
| oauth4webapi                          | 3.8.9            | MIT                       |                                                       |
| on-exit-leak-free                     | 2.1.2            | MIT                       |                                                       |
| openid-client                         | 6.9.1            | MIT                       |                                                       |
| pako                                  | 1.0.11           | (MIT AND Zlib)            |                                                       |
| pdfjs-dist                            | 6.5.438          | Apache-2.0                |                                                       |
| pg                                    | 8.23.1           | MIT                       |                                                       |
| pg-cloudflare                         | 1.4.1            | MIT                       |                                                       |
| pg-connection-string                  | 2.14.1           | MIT                       |                                                       |
| pg-int8                               | 1.0.1            | ISC                       |                                                       |
| pg-pool                               | 3.14.0           | MIT                       |                                                       |
| pg-protocol                           | 1.16.1           | MIT                       |                                                       |
| pg-types                              | 2.2.0            | MIT                       |                                                       |
| pgpass                                | 1.0.5            | MIT                       |                                                       |
| pino                                  | 10.4.0           | MIT                       |                                                       |
| pino-abstract-transport               | 3.0.0            | MIT                       |                                                       |
| pino-std-serializers                  | 7.1.0            | MIT                       |                                                       |
| postgres-array                        | 2.0.0            | MIT                       |                                                       |
| postgres-bytea                        | 1.0.1            | MIT                       |                                                       |
| postgres-date                         | 1.0.7            | MIT                       |                                                       |
| postgres-interval                     | 1.2.0            | MIT                       |                                                       |
| process-nextick-args                  | 2.0.1            | MIT                       |                                                       |
| process-warning                       | 5.1.1            | MIT                       |                                                       |
| quick-format-unescaped                | 4.0.4            | MIT                       |                                                       |
| react                                 | 19.3.1           | MIT                       |                                                       |
| react-dom                             | 19.3.1           | MIT                       |                                                       |
| react-i18next                         | 18.0.4           | MIT                       |                                                       |
| readable-stream                       | 2.3.8            | MIT                       |                                                       |
| real-require                          | 1.0.0            | MIT                       |                                                       |
| require-from-string                   | 2.0.2            | MIT                       |                                                       |
| ret                                   | 0.5.1            | MIT                       |                                                       |
| reusify                               | 1.1.0            | MIT                       |                                                       |
| rfdc                                  | 1.4.1            | MIT                       |                                                       |
| safe-buffer                           | 5.1.2            | MIT                       |                                                       |
| safe-regex2                           | 5.1.2            | MIT                       |                                                       |
| safe-stable-stringify                 | 2.5.0            | MIT                       |                                                       |
| safer-buffer                          | 2.1.2            | MIT                       |                                                       |
| scheduler                             | 0.28.0           | MIT                       |                                                       |
| secure-json-parse                     | 4.1.1            | BSD-3-Clause              |                                                       |
| semver                                | 7.8.6            | ISC                       |                                                       |
| set-cookie-parser                     | 4.1.1            | MIT                       |                                                       |
| setimmediate                          | 1.0.5            | MIT                       |                                                       |
| sonic-boom                            | 4.2.1            | MIT                       |                                                       |
| split2                                | 4.2.0            | ISC                       |                                                       |
| sql-escaper                           | 1.10.5           | MIT                       |                                                       |
| sql.js                                | 1.17.0           | MIT                       |                                                       |
| string_decoder                        | 1.1.1            | MIT                       |                                                       |
| thread-stream                         | 4.2.1            | MIT                       |                                                       |
| toad-cache                            | 3.7.4            | MIT                       |                                                       |
| typescript                            | 5.9.3            | Apache-2.0                |                                                       |
| undici-types                          | 7.24.6, 8.9.0    | MIT                       |                                                       |
| util-deprecate                        | 1.0.2            | MIT                       |                                                       |
| xtend                                 | 4.0.2            | MIT                       |                                                       |
| yaml                                  | 2.9.1            | ISC                       |                                                       |
| zod                                   | 4.6.7            | MIT                       |                                                       |

## Content

Framework packs contain only identifiers, hierarchy and short paraphrased titles of ISO/IEC standards plus a
copyright notice; no standard text is distributed. See docs/FRAMEWORK_PACKS.md.

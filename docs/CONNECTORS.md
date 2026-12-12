# QMS / DMS connectors

The ISMS references controlled documents in an existing QMS/DMS instead of copying them. A reference stores the
connector id, the external document id, the version, and whether it is **pinned** (a fixed version) or **follows
latest**. Metadata (title, version, status, owner, dates) is cached; file content never is.

## Components

- `packages/connector-sdk` — the `DocumentSourceConnector` interface (`capabilities`, `testConnection`, `listChildren`,
  `search`, `getDocument`, `listVersions`, `getContent`, `getRenditionPdf`, `getChanges`), Connector Protocol v1 client
  and signing helpers, a demo connector and a contract test kit (`runConnectorContract`).
- `apps/connector-gateway` — a small service that hosts adapters and exposes them over the protocol. Run it close to
  the QMS (Compose profile `connector`).
- The server's `integrations` module — configures the gateway, refreshes references (`REFRESH_INTERVAL_SEC`, default 900) and receives change events.

## Connector Protocol v1

Authentication: `Authorization: Bearer <token>` (at least 16 characters). Optional HMAC signing: headers
`X-Kestrel-Timestamp` (Unix seconds, ±300 s) and `X-Kestrel-Signature` = hex HMAC-SHA256 over
`${timestamp}\n${METHOD}\n${pathAndQuery}` with the shared secret.

| Method and path                                                | Purpose                                       |
| -------------------------------------------------------------- | --------------------------------------------- |
| `GET /healthz`                                                 | Liveness (no auth)                            |
| `GET /v1/connectors`                                           | List configured connectors                    |
| `POST /v1/test/:id`                                            | Test connectivity                             |
| `GET /v1/connectors/:id/children?parent=`                      | Browse folders and documents                  |
| `GET /v1/connectors/:id/search?q=`                             | Search                                        |
| `GET /v1/connectors/:id/documents/:ext`                        | Document metadata                             |
| `GET /v1/connectors/:id/documents/:ext/versions`               | Version list                                  |
| `GET /v1/connectors/:id/documents/:ext/content?version=`       | Stream original content                       |
| `GET /v1/connectors/:id/documents/:ext/rendition/pdf?version=` | PDF rendition (via Gotenberg when configured) |
| `GET /v1/connectors/:id/changes?since=`                        | Changes since a cursor                        |

When polling detects changes, the gateway POSTs them to the server's `/api/integrations/events`, signed with
`WEBHOOK_SECRET` using the same HMAC scheme.

## SeedDMS adapter

Configured in the gateway JSON file (see `docker/gateway.seeddms.example.json`, or `GATEWAY_CONFIG_JSON`): `baseUrl` of
the SeedDMS REST API, `auth` as `session` (user + `passwordEnv`) or `apikey` (header + `valueEnv`), `rootFolderIds`
(the allowlist; documents outside these folders cannot be browsed or fetched), `uiBaseUrl` for "open in SeedDMS"
links and `pollIntervalSec`. Secrets are read from the environment variables the file names, never from the file.
Use a read-only SeedDMS account. A `seeddms-mock` connector kind exists for evaluation and tests.

## Writing an adapter

Implement `DocumentSourceConnector` from `@kestrel/connector-sdk`, add a `kind` to the gateway config schema and
adapter factory (`apps/connector-gateway/src`), and run the shared contract tests (`runConnectorContract`) against it.

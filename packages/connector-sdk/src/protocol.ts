import type {
  ChangeEvent,
  ConnectorCapability,
  ContentResult,
  DocumentSourceConnector,
  ExternalDocument,
  ExternalFolder,
  ExternalItemRef,
  ExternalVersion,
  Page,
} from "@fathom/core";

/**
 * Connector Protocol v1 — the HTTP contract between the ISMS and the connector gateway.
 *   GET  /v1/connectors
 *   GET  /v1/connectors/{id}/children?folderId=&cursor=
 *   GET  /v1/connectors/{id}/search?q=
 *   GET  /v1/connectors/{id}/documents/{extId}
 *   GET  /v1/connectors/{id}/documents/{extId}/versions
 *   GET  /v1/connectors/{id}/documents/{extId}/content?version=
 *   GET  /v1/connectors/{id}/documents/{extId}/thumbnail?version=&size=
 *   GET  /v1/connectors/{id}/documents/{extId}/rendition/pdf?version=
 *   GET  /v1/connectors/{id}/changes?cursor=
 *   POST /v1/test/{id}
 * Auth: Authorization: Bearer <token>. Optional HMAC: X-Fathom-Timestamp + X-Fathom-Signature
 * = hex(HMAC-SHA256(secret, `${timestamp}\n${method}\n${pathAndQuery}`)).
 */
export const PROTOCOL_VERSION = "v1";

export interface ConnectorDescriptor {
  id: string;
  kind: string;
  name: string;
  capabilities: ConnectorCapability[];
}

export interface HttpProxyOptions {
  baseUrl: string;
  token: string;
  hmacSecret?: string;
  fetch?: typeof fetch;
  /** Request timeout in ms (default 15000). */
  timeoutMs?: number;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signRequest(
  secret: string,
  method: string,
  pathAndQuery: string,
  timestamp = Date.now(),
) {
  return {
    timestamp: String(timestamp),
    signature: await hmacHex(secret, `${timestamp}\n${method.toUpperCase()}\n${pathAndQuery}`),
  };
}

export async function verifySignature(
  secret: string,
  method: string,
  pathAndQuery: string,
  timestamp: string,
  signature: string,
  maxSkewMs = 5 * 60_000,
): Promise<boolean> {
  if (!timestamp || !signature || Math.abs(Date.now() - Number(timestamp)) > maxSkewMs) return false;
  const expected = await hmacHex(secret, `${timestamp}\n${method.toUpperCase()}\n${pathAndQuery}`);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

export class ConnectorProtocolClient {
  private f: typeof fetch;
  constructor(private readonly o: HttpProxyOptions) {
    this.f = o.fetch ?? ((...a) => fetch(...a));
  }

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const url = new URL(`/${PROTOCOL_VERSION}${path}`, this.o.baseUrl);
    const method = (init.method ?? "GET").toUpperCase();
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.o.token}`);
    if (this.o.hmacSecret) {
      const s = await signRequest(this.o.hmacSecret, method, url.pathname + url.search);
      headers.set("X-Fathom-Timestamp", s.timestamp);
      headers.set("X-Fathom-Signature", s.signature);
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.o.timeoutMs ?? 15000);
    try {
      const res = await this.f(url, { ...init, method, headers, signal: ctrl.signal });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Gateway ${method} ${url.pathname} failed: ${res.status} ${body.slice(0, 200)}`);
      }
      return res;
    } finally {
      clearTimeout(t);
    }
  }

  async json<T>(path: string, init?: RequestInit): Promise<T> {
    return (await this.request(path, init)).json() as Promise<T>;
  }

  listConnectors() {
    return this.json<ConnectorDescriptor[]>("/connectors");
  }
}

/** DocumentSourceConnector implemented over the Connector Protocol (ISMS side). */
export class HttpProxyConnector implements DocumentSourceConnector {
  constructor(
    private readonly client: ConnectorProtocolClient,
    private readonly d: ConnectorDescriptor,
  ) {}
  get id() {
    return this.d.id;
  }
  get kind() {
    return this.d.kind;
  }
  get name() {
    return this.d.name;
  }
  private p(rest: string) {
    return `/connectors/${encodeURIComponent(this.d.id)}${rest}`;
  }
  async capabilities() {
    return this.d.capabilities;
  }
  testConnection() {
    return this.client.json<{ ok: boolean; message?: string; serverVersion?: string }>(
      `/test/${encodeURIComponent(this.d.id)}`,
      { method: "POST" },
    );
  }
  listChildren(folderId: string | null, cursor?: string) {
    const q = new URLSearchParams();
    if (folderId) q.set("folderId", folderId);
    if (cursor) q.set("cursor", cursor);
    return this.client.json<Page<ExternalFolder | ExternalDocument>>(this.p(`/children?${q}`));
  }
  search(query: string, cursor?: string) {
    const q = new URLSearchParams({ q: query });
    if (cursor) q.set("cursor", cursor);
    return this.client.json<Page<ExternalDocument>>(this.p(`/search?${q}`));
  }
  getDocument(externalId: string) {
    return this.client.json<ExternalDocument>(this.p(`/documents/${encodeURIComponent(externalId)}`));
  }
  listVersions(externalId: string) {
    return this.client.json<ExternalVersion[]>(
      this.p(`/documents/${encodeURIComponent(externalId)}/versions`),
    );
  }
  private async stream(path: string): Promise<ContentResult> {
    const res = await this.client.request(this.p(path));
    const cd = res.headers.get("content-disposition") ?? "";
    const fileName = decodeURIComponent(
      /filename\*=UTF-8''([^;]+)/.exec(cd)?.[1] ?? /filename="?([^";]+)"?/.exec(cd)?.[1] ?? "document",
    );
    return {
      stream: res.body!,
      mimeType: res.headers.get("content-type") ?? "application/octet-stream",
      fileName,
      sizeBytes: Number(res.headers.get("content-length")) || undefined,
    };
  }
  getContent(ref: ExternalItemRef) {
    const v =
      ref.versionId && ref.versionId !== "latest" ? `?version=${encodeURIComponent(ref.versionId)}` : "";
    return this.stream(`/documents/${encodeURIComponent(ref.externalId)}/content${v}`);
  }
  getRenditionPdf(ref: ExternalItemRef) {
    const v =
      ref.versionId && ref.versionId !== "latest" ? `?version=${encodeURIComponent(ref.versionId)}` : "";
    return this.stream(`/documents/${encodeURIComponent(ref.externalId)}/rendition/pdf${v}`);
  }
  async getThumbnail(ref: ExternalItemRef, size: "s" | "m" | "l") {
    const q = new URLSearchParams({ size });
    if (ref.versionId && ref.versionId !== "latest") q.set("version", ref.versionId);
    const r = await this.stream(`/documents/${encodeURIComponent(ref.externalId)}/thumbnail?${q}`);
    return { stream: r.stream, mimeType: r.mimeType };
  }
  getChanges(sinceCursor?: string) {
    return this.client.json<{ events: ChangeEvent[]; nextCursor: string }>(
      this.p(`/changes${sinceCursor ? `?cursor=${encodeURIComponent(sinceCursor)}` : ""}`),
    );
  }
}

/** Discover connectors exposed by a gateway and wrap them as HttpProxyConnectors. */
export async function connectGateway(o: HttpProxyOptions): Promise<HttpProxyConnector[]> {
  const client = new ConnectorProtocolClient(o);
  return (await client.listConnectors()).map((d) => new HttpProxyConnector(client, d));
}

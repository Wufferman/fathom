import type { OpDef } from "./kernel.js";

/** Shared op ↔ HTTP mapping used by the Fastify server and HttpApiClient. */
export function pathParams(path: string): string[] {
  return [...path.matchAll(/:(\w+)/g)].map((m) => m[1]!);
}

export function buildRequest(
  op: Pick<OpDef, "method" | "path">,
  input: Record<string, unknown> = {},
  prefix = "/api",
): { method: string; url: string; body?: string } {
  const rest: Record<string, unknown> = { ...input };
  let url = op.path.replace(/:(\w+)/g, (_, k: string) => {
    const v = rest[k];
    delete rest[k];
    return encodeURIComponent(String(v ?? ""));
  });
  url = prefix + url;
  if (op.method === "GET" || op.method === "DELETE") {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(rest)) {
      if (v === undefined || v === null) continue;
      qs.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    }
    const q = qs.toString();
    return { method: op.method, url: q ? `${url}?${q}` : url };
  }
  return { method: op.method, url, body: JSON.stringify(rest) };
}

/** Merge path params, query and body into a single op input. Query values that look like JSON arrays/objects are parsed. */
export function mergeHttpInput(
  params: Record<string, string>,
  query: Record<string, unknown>,
  body: unknown,
): Record<string, unknown> {
  const q: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(query ?? {})) {
    if (typeof v === "string" && (v.startsWith("[") || v.startsWith("{"))) {
      try {
        q[k] = JSON.parse(v);
        continue;
      } catch {
        /* keep string */
      }
    }
    if (v === "true") q[k] = true;
    else if (v === "false") q[k] = false;
    else q[k] = v;
  }
  return { ...q, ...((body && typeof body === "object" ? body : {}) as Record<string, unknown>), ...params };
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

/** The single API surface used by the web UI. Two implementations: HttpApiClient and LocalApiClient. */
export interface ApiClient {
  call<O = unknown>(op: string, input?: Record<string, unknown>): Promise<O>;
  /** Fetch binary content of an external document (server: via gateway; demo: bundled files). */
  fetchContent(ref: {
    connectorId: string;
    externalId: string;
    versionId?: string | null;
  }): Promise<{ blob: Blob; mimeType: string; fileName: string }>;
  readonly runtime: "server" | "local";
}

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

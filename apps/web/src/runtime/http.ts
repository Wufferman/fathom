import { ApiError, buildRequest, type ApiClient } from "@fathom/core";

interface OpMeta {
  name: string;
  method: string;
  path: string;
}

/** Talks to the Fastify server. Session cookie (httpOnly) + CSRF header for state-changing requests. */
export class HttpApiClient implements ApiClient {
  readonly runtime = "server" as const;
  private csrf: string | null = sessionStorage.getItem("fathom-csrf");
  private constructor(private readonly ops: Map<string, OpMeta>) {}

  static async create(): Promise<HttpApiClient> {
    const res = await fetch("/api/ops", { credentials: "same-origin" });
    if (!res.ok) throw new Error(`Cannot reach the Fathom API (${res.status})`);
    const ops = (await res.json()) as OpMeta[];
    return new HttpApiClient(new Map(ops.map((o) => [o.name, o])));
  }

  setCsrf(token: string | null) {
    this.csrf = token;
    if (token) sessionStorage.setItem("fathom-csrf", token);
    else sessionStorage.removeItem("fathom-csrf");
  }

  async refreshCsrf() {
    const r = await fetch("/api/auth/csrf", { credentials: "same-origin" });
    if (r.ok) this.setCsrf(((await r.json()) as { csrf: string }).csrf);
  }

  async call<O>(op: string, input: Record<string, unknown> = {}): Promise<O> {
    const meta = this.ops.get(op);
    if (!meta) throw new ApiError("unknown_op", `Unknown operation ${op}`, 404);
    const req = buildRequest(meta as never, input);
    const headers: Record<string, string> = { accept: "application/json" };
    if (req.body) headers["content-type"] = "application/json";
    if (req.method !== "GET" && this.csrf) headers["x-csrf-token"] = this.csrf;
    let res = await fetch(req.url, {
      method: req.method,
      body: req.body,
      headers,
      credentials: "same-origin",
    });
    if (res.status === 403 && req.method !== "GET") {
      const body = (await res
        .clone()
        .json()
        .catch(() => null)) as { error?: { code?: string } } | null;
      if (body?.error?.code === "csrf") {
        await this.refreshCsrf();
        if (this.csrf) headers["x-csrf-token"] = this.csrf;
        res = await fetch(req.url, {
          method: req.method,
          body: req.body,
          headers,
          credentials: "same-origin",
        });
      }
    }
    if (op === "auth.login" && res.ok) {
      const r = (await res.json()) as { csrf: string };
      this.setCsrf(r.csrf);
      return r as O;
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as {
        error?: { code: string; message: string; details?: unknown };
      };
      throw new ApiError(
        body.error?.code ?? "http_error",
        body.error?.message ?? res.statusText,
        res.status,
        body.error?.details,
      );
    }
    if (op === "auth.logout") this.setCsrf(null);
    return (await res.json()) as O;
  }

  async fetchContent(ref: { connectorId: string; externalId: string; versionId?: string | null }) {
    const q = ref.versionId ? `?version=${encodeURIComponent(ref.versionId)}` : "";
    const res = await fetch(
      `/api/connectors/${encodeURIComponent(ref.connectorId)}/documents/${encodeURIComponent(ref.externalId)}/content${q}`,
      { credentials: "same-origin" },
    );
    if (!res.ok) throw new ApiError("content_failed", `Could not load document (${res.status})`, res.status);
    const cd = res.headers.get("content-disposition") ?? "";
    const fileName = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(cd)?.[1] ?? "document");
    return {
      blob: await res.blob(),
      mimeType: res.headers.get("content-type") ?? "application/octet-stream",
      fileName,
    };
  }
}

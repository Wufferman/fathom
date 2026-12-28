import Fastify, { type FastifyInstance } from "fastify";
import { Readable } from "node:stream";
import { verifySignature, signRequest } from "@fathom/connector-sdk";
import type { DocumentSourceConnector } from "@fathom/core";
import { DiskContentCache, TtlCache } from "./cache.js";
import { requireEnv, type GatewayConfig } from "./config.js";
import { SeedDmsConnector } from "./adapters/seeddms.js";
import { createSeedDmsMock } from "./adapters/seeddms-mock.js";

export interface GatewayDeps {
  config: GatewayConfig;
  env?: NodeJS.ProcessEnv;
  /** Override connector instances (tests). */
  connectors?: DocumentSourceConnector[];
  fetch?: typeof fetch;
  logger?: boolean;
}

export function buildConnectors(config: GatewayConfig, env: NodeJS.ProcessEnv): DocumentSourceConnector[] {
  return config.connectors.map((c) => {
    if (c.kind === "seeddms")
      return new SeedDmsConnector({
        id: c.id,
        name: c.name,
        baseUrl: c.baseUrl,
        uiBaseUrl: c.uiBaseUrl,
        rootFolderIds: c.rootFolderIds,
        auth:
          c.auth.mode === "session"
            ? { mode: "session", user: c.auth.user, password: requireEnv(c.auth.passwordEnv, env) }
            : { mode: "apikey", header: c.auth.header, value: requireEnv(c.auth.valueEnv, env) },
      });
    const mock = createSeedDmsMock();
    return new SeedDmsConnector({
      id: c.id,
      name: c.name ?? "SeedDMS (mock)",
      baseUrl: "http://seeddms.mock/restapi/index.php",
      rootFolderIds: c.rootFolderIds ?? ["10"],
      auth: { mode: "session", user: mock.state.user, password: mock.state.pass },
      fetch: mock.fetch,
    });
  });
}

export async function buildGateway(
  deps: GatewayDeps,
): Promise<{ app: FastifyInstance; connectors: DocumentSourceConnector[]; poll(): Promise<number> }> {
  const env = deps.env ?? process.env;
  const cfg = deps.config;
  const tokens = new Set(cfg.tokenEnvs.map((n) => env[n]).filter((v): v is string => !!v));
  if (!tokens.size) throw new Error(`No gateway token configured (set ${cfg.tokenEnvs.join(" or ")})`);
  if ([...tokens].some((t) => t.length < 16))
    throw new Error("Gateway tokens must be at least 16 characters (use: openssl rand -hex 32)");
  const hmac = cfg.hmacSecretEnv ? requireEnv(cfg.hmacSecretEnv, env) : undefined;
  const connectors = deps.connectors ?? buildConnectors(cfg, env);
  const byId = new Map(connectors.map((c) => [c.id, c]));
  const meta = new TtlCache(cfg.cache.metadataTtlSec * 1000);
  const content = new DiskContentCache(cfg.cache.dir, cfg.cache.maxBytes);
  const f = deps.fetch ?? fetch;

  const app = Fastify({ logger: deps.logger ?? false });

  app.get("/healthz", async () => ({ ok: true, connectors: connectors.length }));

  app.addHook("onRequest", async (req, reply) => {
    if (req.url === "/healthz") return;
    const auth = req.headers.authorization ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!tokens.has(token)) return reply.code(401).send({ error: "unauthorized" });
    if (hmac) {
      const ok = await verifySignature(
        hmac,
        req.method,
        req.url,
        String(req.headers["x-fathom-timestamp"] ?? ""),
        String(req.headers["x-fathom-signature"] ?? ""),
      );
      if (!ok) return reply.code(401).send({ error: "bad_signature" });
    }
  });

  const conn = (id: string) => {
    const c = byId.get(id);
    if (!c) throw Object.assign(new Error(`Unknown connector ${id}`), { statusCode: 404 });
    return c;
  };

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const status =
      err.statusCode ??
      (/not found|No such/i.test(err.message)
        ? 404
        : /outside the allowlisted/.test(err.message)
          ? 403
          : 502);
    reply.code(status).send({ error: err.message });
  });

  app.get("/v1/connectors", async () =>
    Promise.all(
      connectors.map(async (c) => ({
        id: c.id,
        kind: c.kind,
        name: c.name,
        capabilities: [
          ...new Set([
            ...(await c.capabilities()),
            ...(cfg.gotenbergUrl ? (["rendition_pdf"] as const) : []),
          ]),
        ],
      })),
    ),
  );
  app.post<{ Params: { id: string } }>("/v1/test/:id", async (req) => conn(req.params.id).testConnection());
  app.get<{ Params: { id: string }; Querystring: { folderId?: string; cursor?: string } }>(
    "/v1/connectors/:id/children",
    async (req) =>
      meta.wrap(`children:${req.params.id}:${req.query.folderId ?? ""}:${req.query.cursor ?? ""}`, () =>
        conn(req.params.id).listChildren(req.query.folderId ?? null, req.query.cursor),
      ),
  );
  app.get<{ Params: { id: string }; Querystring: { q: string } }>(
    "/v1/connectors/:id/search",
    async (req) => {
      const c = conn(req.params.id);
      if (!c.search) throw Object.assign(new Error("Search not supported"), { statusCode: 400 });
      return c.search(req.query.q ?? "");
    },
  );
  app.get<{ Params: { id: string; ext: string } }>("/v1/connectors/:id/documents/:ext", async (req) =>
    meta.wrap(`doc:${req.params.id}:${req.params.ext}`, () =>
      conn(req.params.id).getDocument(req.params.ext),
    ),
  );
  app.get<{ Params: { id: string; ext: string } }>(
    "/v1/connectors/:id/documents/:ext/versions",
    async (req) => {
      const c = conn(req.params.id);
      return meta.wrap(`versions:${req.params.id}:${req.params.ext}`, async () =>
        c.listVersions ? c.listVersions(req.params.ext) : [],
      );
    },
  );

  /** Resolve "latest" to a concrete version so content can be cached immutably. */
  const resolveVersion = async (c: DocumentSourceConnector, ext: string, version?: string) => {
    if (version && version !== "latest") return version;
    const d = await meta.wrap(`doc:${c.id}:${ext}`, () => c.getDocument(ext));
    return d.latestVersionId ?? "latest";
  };

  const fetchContent = async (c: DocumentSourceConnector, ext: string, version: string) => {
    const key = ["content", c.id, ext, version];
    const hit = version !== "latest" ? await content.get(key) : null;
    if (hit) return hit;
    const r = await c.getContent({ connectorId: c.id, externalId: ext, versionId: version });
    const data = Buffer.from(await new Response(r.stream).arrayBuffer());
    const metaInfo = { mimeType: r.mimeType, fileName: r.fileName };
    if (version !== "latest") await content.put(key, data, metaInfo);
    return { data, meta: metaInfo };
  };

  const send = (
    reply: import("fastify").FastifyReply,
    data: Buffer,
    m: { mimeType: string; fileName: string },
  ) =>
    reply
      .header("content-type", m.mimeType)
      .header("content-length", data.length)
      .header("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(m.fileName)}`)
      .header("cache-control", "private, max-age=300")
      .header("x-content-type-options", "nosniff")
      .send(data);

  app.get<{ Params: { id: string; ext: string }; Querystring: { version?: string } }>(
    "/v1/connectors/:id/documents/:ext/content",
    async (req, reply) => {
      const c = conn(req.params.id);
      const v = await resolveVersion(c, req.params.ext, req.query.version);
      const r = await fetchContent(c, req.params.ext, v);
      return send(reply, r.data, r.meta);
    },
  );

  app.get<{ Params: { id: string; ext: string }; Querystring: { version?: string } }>(
    "/v1/connectors/:id/documents/:ext/rendition/pdf",
    async (req, reply) => {
      if (!cfg.gotenbergUrl) return reply.code(501).send({ error: "PDF renditions require gotenbergUrl" });
      const c = conn(req.params.id);
      const v = await resolveVersion(c, req.params.ext, req.query.version);
      const key = ["pdf", c.id, req.params.ext, v];
      const hit = await content.get(key);
      if (hit) return send(reply, hit.data, hit.meta);
      const src = await fetchContent(c, req.params.ext, v);
      if (src.meta.mimeType === "application/pdf") return send(reply, src.data, src.meta);
      const form = new FormData();
      form.append(
        "files",
        new Blob([new Uint8Array(src.data)], { type: src.meta.mimeType }),
        src.meta.fileName,
      );
      const res = await f(`${cfg.gotenbergUrl.replace(/\/$/, "")}/forms/libreoffice/convert`, {
        method: "POST",
        body: form,
      });
      if (!res.ok) return reply.code(502).send({ error: `Conversion failed (${res.status})` });
      const pdf = Buffer.from(await res.arrayBuffer());
      const m = { mimeType: "application/pdf", fileName: src.meta.fileName.replace(/\.[^.]+$/, "") + ".pdf" };
      await content.put(key, pdf, m);
      return send(reply, pdf, m);
    },
  );

  app.get<{ Params: { id: string }; Querystring: { cursor?: string } }>(
    "/v1/connectors/:id/changes",
    async (req) => {
      const c = conn(req.params.id);
      if (!c.getChanges) return { events: [], nextCursor: req.query.cursor ?? "" };
      const r = await c.getChanges(req.query.cursor);
      if (r.events.length) meta.clear();
      return r;
    },
  );

  // Polling scheduler → signed push to the ISMS webhook
  const cursors = new Map<string, string>();
  const poll = async (): Promise<number> => {
    let pushed = 0;
    for (const c of connectors) {
      if (!c.getChanges) continue;
      try {
        const r = await c.getChanges(cursors.get(c.id));
        const first = !cursors.has(c.id);
        cursors.set(c.id, r.nextCursor);
        if (r.events.length) meta.clear();
        if (first || !r.events.length || !cfg.ismsWebhook) continue;
        const secret = requireEnv(cfg.ismsWebhook.secretEnv, env);
        const body = JSON.stringify({ connectorId: c.id, events: r.events });
        const url = new URL(cfg.ismsWebhook.url);
        const sig = await signRequest(secret, "POST", url.pathname);
        await f(url, {
          method: "POST",
          body,
          headers: {
            "content-type": "application/json",
            "x-fathom-timestamp": sig.timestamp,
            "x-fathom-signature": sig.signature,
          },
        });
        pushed += r.events.length;
      } catch (e) {
        app.log.warn({ err: (e as Error).message, connector: c.id }, "poll failed");
      }
    }
    return pushed;
  };

  return { app, connectors, poll };
}

export { Readable };

import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { Readable } from "node:stream";
import { z } from "zod";
import { verifySignature } from "@fathom/connector-sdk";
import {
  AppError,
  actorForSession,
  assertCan,
  mergeHttpInput,
  refreshExternalRefs,
  SESSION_TTL_MS,
  type Actor,
  type Kernel,
  type OpDef,
} from "@fathom/core";
import type { ServerConfig } from "./config.js";
import { registerOidc } from "./oidc.js";
import { registerAtrium } from "./atrium.js";

/** Session cookie name; with HTTPS the __Host- prefix pins it to this host, path "/" and Secure. */
export const sessionCookieName = (secure: boolean) => (secure ? "__Host-fathom_session" : "fathom_session");

const PERMISSIONS_POLICY = [
  "accelerometer=()",
  "autoplay=()",
  "camera=()",
  "display-capture=()",
  "encrypted-media=()",
  "fullscreen=(self)",
  "geolocation=()",
  "gyroscope=()",
  "hid=()",
  "magnetometer=()",
  "microphone=()",
  "midi=()",
  "payment=()",
  "publickey-credentials-get=(self)",
  "screen-wake-lock=()",
  "serial=()",
  "usb=()",
  "xr-spatial-tracking=()",
].join(", ");

declare module "fastify" {
  interface FastifyRequest {
    actor: Actor | null;
    sessionToken: string | null;
  }
}

export async function buildApp(
  kernel: Kernel,
  cfg: ServerConfig,
  opts: {
    logger?: boolean;
    atrium?: Parameters<typeof registerAtrium>[3];
    /** Why the last nightly backup failed, or null. */
    backupFailure?: () => string | null;
  } = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? false,
    trustProxy: cfg.trustProxy,
    bodyLimit: 10 * 1024 * 1024,
  });

  const COOKIE = sessionCookieName(cfg.cookieSecure);
  // See docs/SECURITY-HEADERS.md for the reasoning behind each header.
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        fontSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        workerSrc: ["'self'", "blob:"],
        frameSrc: ["'self'", "blob:"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        // Only Atrium (the parent application, when ATRIUM_URL is set) may show Fathom in a frame.
        frameAncestors: cfg.atrium.origin ? ["'self'", cfg.atrium.origin] : ["'none'"],
        formAction: ["'self'"],
        scriptSrcAttr: ["'none'"],
        manifestSrc: ["'self'"],
        mediaSrc: ["'self'", "blob:"],
        // Only when served over HTTPS: on a plain-HTTP evaluation install it would break every asset request.
        ...(cfg.cookieSecure ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    // COEP require-corp would block blob: previews in some browsers and buys nothing without SharedArrayBuffer use.
    crossOriginEmbedderPolicy: false,
    // X-Frame-Options cannot name another origin; with Atrium, frame-ancestors alone decides.
    frameguard: cfg.atrium.origin ? false : { action: "deny" },
    // No HSTS: the reverse proxy in front decides about HTTPS. Sent from here it pins the host to HTTPS in
    // every browser for two years, and a host that later serves plain http (or another port) becomes unreachable.
    strictTransportSecurity: false,
  });
  app.addHook("onSend", async (req, reply) => {
    reply.header("permissions-policy", PERMISSIONS_POLICY);
    if (req.url.startsWith("/api/") && !reply.hasHeader("cache-control"))
      reply.header("cache-control", "no-store");
  });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  app.decorateRequest("actor", null);
  app.decorateRequest("sessionToken", null);

  app.addHook("onRequest", async (req) => {
    const token = req.cookies[COOKIE];
    if (!token) return;
    const s = await actorForSession(kernel.context(kernel.store, null), token);
    if (!s) return;
    req.actor = s.actor;
    req.sessionToken = token;
    // CSRF: cookie-authenticated state-changing requests must echo the session's CSRF token.
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.url.startsWith("/api/") &&
      !req.url.startsWith("/api/auth/login")
    ) {
      if (req.headers["x-csrf-token"] !== s.csrf)
        throw new AppError("csrf", "Missing or invalid CSRF token", 403);
    }
  });

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, req, reply) => {
    if (err instanceof AppError)
      return reply
        .code(err.status)
        .send({ error: { code: err.code, message: err.message, details: err.details } });
    if (err.statusCode === 429)
      return reply.code(429).send({ error: { code: "rate_limited", message: "Too many requests" } });
    if (err.statusCode && err.statusCode < 500)
      return reply
        .code(err.statusCode)
        .send({ error: { code: err.code ?? "bad_request", message: err.message } });
    req.log.error(err);
    return reply.code(500).send({ error: { code: "internal", message: "Internal error" } });
  });

  const setSessionCookie = (reply: FastifyReply, token: string) =>
    reply.setCookie(COOKIE, token, {
      httpOnly: true,
      secure: cfg.cookieSecure,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_MS / 1000,
    });

  // Login/logout need cookie handling; all other ops are mapped generically.
  app.post(
    "/api/auth/login",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const r = await kernel.invoke<{ token: string; csrf: string; user: unknown }>(
        "auth.login",
        req.body,
        null,
      );
      setSessionCookie(reply, r.token);
      return { csrf: r.csrf, user: r.user };
    },
  );
  app.post("/api/auth/logout", async (req, reply) => {
    if (req.sessionToken) await kernel.invoke("auth.logout", { token: req.sessionToken }, req.actor);
    reply.clearCookie(COOKIE, { path: "/", secure: cfg.cookieSecure });
    return { ok: true };
  });
  app.get("/api/auth/csrf", async (req) => {
    if (!req.sessionToken) throw new AppError("unauthenticated", "Login required", 401);
    return { csrf: (await actorForSession(kernel.context(kernel.store, null), req.sessionToken))?.csrf };
  });
  registerOidc(app, kernel, cfg, setSessionCookie);
  app.post(
    "/api/setup/bootstrap",
    { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } },
    async (req) => kernel.invoke("setup.bootstrap", req.body, null),
  );

  const skip = new Set(["auth.login", "auth.logout", "setup.bootstrap"]);
  for (const op of kernel.ops.values()) {
    if (skip.has(op.name)) continue;
    const url = "/api" + op.path;
    app.route({
      method: op.method,
      url,
      handler: async (req: FastifyRequest) =>
        kernel.invoke(
          op.name,
          mergeHttpInput(
            req.params as Record<string, string>,
            req.query as Record<string, unknown>,
            req.body,
          ),
          req.actor,
        ),
    });
  }

  // --- external document content (streamed, never stored in the ISMS) ---------------------------
  const contentRoute =
    (kind: "content" | "pdf") =>
    async (
      req: FastifyRequest<{ Params: { id: string; ext: string }; Querystring: { version?: string } }>,
      reply: FastifyReply,
    ) => {
      assertCan(req.actor, "documents.read");
      const c = kernel.connectors.get(req.params.id);
      if (!c) throw new AppError("connector_unavailable", "Connector not available", 404);
      const ref = { connectorId: c.id, externalId: req.params.ext, versionId: req.query.version || "latest" };
      if (kind === "pdf" && !c.getRenditionPdf)
        throw new AppError("not_supported", "No PDF rendition available", 404);
      const r = kind === "pdf" ? await c.getRenditionPdf!(ref) : await c.getContent(ref);
      reply
        .header("content-type", r.mimeType)
        .header("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(r.fileName)}`)
        .header("x-content-type-options", "nosniff")
        .header("cache-control", "private, max-age=60")
        .header("content-security-policy", "default-src 'none'; sandbox");
      if (r.sizeBytes) reply.header("content-length", r.sizeBytes);
      return reply.send(Readable.fromWeb(r.stream as import("node:stream/web").ReadableStream));
    };
  app.get("/api/connectors/:id/documents/:ext/content", contentRoute("content"));
  app.get("/api/connectors/:id/documents/:ext/rendition/pdf", contentRoute("pdf"));

  // --- webhook from the connector gateway: document changed → refresh "newer version" state ---------
  app.post("/api/integrations/events", async (req, reply) => {
    if (!cfg.webhookSecret)
      return reply.code(404).send({ error: { code: "disabled", message: "Webhook not configured" } });
    const ok = await verifySignature(
      cfg.webhookSecret,
      "POST",
      req.url.split("?")[0]!,
      String(req.headers["x-fathom-timestamp"] ?? ""),
      String(req.headers["x-fathom-signature"] ?? ""),
    );
    if (!ok) return reply.code(401).send({ error: { code: "bad_signature", message: "Invalid signature" } });
    const body = z
      .object({ connectorId: z.string(), events: z.array(z.object({ externalId: z.string() })) })
      .parse(req.body);
    const updated = await refreshExternalRefs(
      kernel.context(kernel.store, null),
      body.connectorId,
      body.events.map((e) => e.externalId),
    );
    return { updated };
  });

  app.get("/api/openapi.json", async () => openApi(kernel));
  app.get("/api/docs", async (_req, reply) => reply.type("text/html").send(docsHtml(kernel)));
  // { ok } for existing monitors; status and version follow Atrium's health@1.
  app.get("/healthz", async () => ({ ok: true, status: "ok", version: process.env.APP_VERSION ?? "0.1.0" }));
  if (cfg.atrium.enabled)
    await registerAtrium(app, kernel, cfg, { backupFailure: opts.backupFailure, ...opts.atrium });

  if (cfg.staticDir && existsSync(cfg.staticDir)) {
    await app.register(fastifyStatic, {
      root: cfg.staticDir,
      wildcard: false,
      index: ["index.html"],
      // The build writes .br and .gz copies of scripts and styles; browsers that accept them get those.
      preCompressed: true,
      cacheControl: false,
      // Hashed build assets never change; the HTML shell must always be revalidated.
      setHeaders: (res, path) =>
        res.setHeader(
          "cache-control",
          /[\\/]assets[\\/]/.test(path) ? "public, max-age=31536000, immutable" : "no-cache",
        ),
    });
    app.setNotFoundHandler((req, reply) => {
      const path = req.url.split("?")[0]!;
      if (path.startsWith("/api/") || /\.[a-z0-9]+$/i.test(path))
        return reply.code(404).send({ error: { code: "not_found", message: "Not found" } });
      return reply.header("cache-control", "no-cache").sendFile("index.html");
    });
  }
  return app;
}

function openApi(kernel: Kernel) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of kernel.ops.values() as Iterable<OpDef>) {
    const p = "/api" + op.path.replace(/:(\w+)/g, "{$1}");
    const params = [...op.path.matchAll(/:(\w+)/g)].map((m) => ({
      name: m[1],
      in: "path",
      required: true,
      schema: { type: "string" },
    }));
    let schema: unknown = {};
    try {
      schema = z.toJSONSchema(op.input as z.ZodType, { unrepresentable: "any" });
    } catch {
      schema = {};
    }
    (paths[p] ??= {})[op.method.toLowerCase()] = {
      operationId: op.name,
      tags: [op.module ?? "core"],
      summary: op.summary ?? op.name,
      parameters: params,
      ...(op.method === "GET" || op.method === "DELETE"
        ? {}
        : { requestBody: { content: { "application/json": { schema } } } }),
      responses: {
        "200": { description: "OK" },
        "4XX": { description: "Error: { error: { code, message } }" },
      },
      "x-permission": op.permission ?? "authenticated",
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Fathom API",
      version: "0.1.0",
      description: "Cookie session + X-CSRF-Token header for state-changing requests.",
    },
    paths,
  };
}

function docsHtml(kernel: Kernel) {
  const rows = [...kernel.ops.values()]
    .map(
      (o) =>
        `<tr><td><code>${o.method}</code></td><td><code>/api${o.path}</code></td><td>${o.name}</td><td>${o.module ?? ""}</td><td>${o.permission === null ? "public" : (o.permission ?? "authenticated")}</td></tr>`,
    )
    .join("");
  return `<!doctype html><meta charset="utf-8"><title>Fathom API</title><style>body{font:14px system-ui;margin:2rem}td{padding:2px 8px;border-bottom:1px solid #eee}</style><h1>Fathom API</h1><p>Machine-readable spec: <a href="/api/openapi.json">/api/openapi.json</a></p><table><tr><th>Method</th><th>Path</th><th>Operation</th><th>Module</th><th>Permission</th></tr>${rows}</table>`;
}

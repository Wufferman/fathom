/**
 * Fathom as part of Atrium, the parent application (https://github.com/wufferman/atrium). Everything here is off unless
 * ATRIUM_URL is set; see docs/ATRIUM.md.
 *
 * - /.well-known/atrium.json describes Fathom; /.well-known/atrium-confirm proves it consents to that one Atrium.
 * - Sign-in, inventory (inventory.sbom@1), notifications (notify@1) and events use ATRIUM_CLIENT_SECRET.
 * - incident.create@1 (/api/atrium/incidents) records incidents from other systems (an uptime monitor's outages).
 * - /mcp offers Fathom's read operations to AI clients through Atrium's MCP gateway, as the person asking.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  AtriumTokenError,
  MANIFEST_DEFAULTS,
  atriumClient,
  confirmPath,
  confirmResponse,
  defineManifest,
  manifestPath,
  manifestResponse,
  mcpServer,
  registerWithAtrium,
  verifyAtriumEvent,
  verifyAtriumToken,
  type Manifest,
  type McpTool,
} from "@atrium/sdk";
import {
  ROLES,
  SYSTEM_ACTOR,
  actorFromUser,
  can,
  type Actor,
  type EventSink,
  type Kernel,
  type NextAction,
  type Notification,
  type Notifier,
  type OpDef,
  type RecordHit,
  type Role,
  type UserRow,
} from "@fathom/core";
import type { SbomSource, SourcedSbom } from "@fathom/module-vulnerabilities/sources";
import { runVulnerabilityWatch } from "@fathom/module-vulnerabilities";
import type { ServerConfig } from "./config.js";

export const SYSTEM_ID = "fathom";

/** What Atrium signs for Fathom (the default, quantum safe): nothing else is accepted. */
const TOKEN_SIGNING = MANIFEST_DEFAULTS.tokenSigning;
const isRole = (r: string): r is Role => (ROLES as readonly string[]).includes(r);
const VERSION = process.env.APP_VERSION ?? "0.1.0";

const ROLE_LABELS: Record<Role, { en: string; da: string }> = {
  admin: { en: "Administrator", da: "Administrator" },
  isms_manager: { en: "ISMS manager", da: "ISMS-ansvarlig" },
  contributor: { en: "Contributor", da: "Bidragyder" },
  auditor: { en: "Auditor", da: "Auditor" },
  viewer: { en: "Viewer", da: "Læser" },
};

/** What Fathom tells Atrium about itself. */
export function fathomManifest(cfg: ServerConfig): Manifest {
  if (!cfg.publicUrl)
    throw new Error(
      "ATRIUM_URL needs PUBLIC_URL as well: the URL people reach Fathom at, e.g. https://fathom.example.com",
    );
  return defineManifest({
    atrium: 1,
    id: SYSTEM_ID,
    name: "Fathom",
    version: VERSION,
    description:
      "Information security management (ISO 27001, NIS2): risks, controls, documents, audits and a watch for vulnerable software.",
    baseUrl: cfg.publicUrl,
    icon: "/favicon.svg",
    docs: "https://github.com/wufferman/fathom",
    roles: ROLES.map((id) => ({ id, label: ROLE_LABELS[id] })),
    ui: {
      embed: "iframe",
      nav: [
        { label: { en: "Overview", da: "Overblik" }, path: "/", icon: "gauge" },
        { label: { en: "Risks", da: "Risici" }, path: "/risks", icon: "alert-triangle" },
        { label: { en: "Vulnerabilities", da: "Sårbarheder" }, path: "/vulnerabilities", icon: "shield" },
        { label: { en: "Documents", da: "Dokumenter" }, path: "/documents", icon: "file-text" },
        { label: { en: "Tasks", da: "Opgaver" }, path: "/tasks", icon: "check-square" },
      ],
      settingsPath: "/admin/modules",
    },
    auth: { oidc: { redirectUris: ["/api/auth/oidc/callback"], roleClaim: "roles" } },
    provides: [
      {
        capability: "search@1",
        href: "/api/atrium/search",
        description:
          "Risks, assets, controls, vulnerabilities, incidents, policies, suppliers and the other records, for Atrium's search.",
      },
      {
        capability: "attention@1",
        href: "/api/atrium/attention",
        description:
          "What is overdue or has a deadline: vulnerabilities, incidents to report, tasks and reviews.",
      },
      {
        capability: "incident.create@1",
        href: "/api/atrium/incidents",
        description:
          "Records an incident (an outage from an uptime monitor) in the incident log, and keeps it current.",
      },
    ],
    requires: [
      {
        capability: "inventory.sbom@1",
        optional: true,
        description: "The software in use, for the vulnerability watch (when ARCHLENS_URL is not set).",
      },
      {
        capability: "notify@1",
        optional: true,
        description: "Tells people about new and known-exploited vulnerabilities.",
      },
    ],
    events: {
      emits: ["fathom.cve.matched@1"],
      subscribes: ["archlens.landscape.changed@1"],
      endpoint: "/api/atrium/events",
    },
    mcp: {
      url: "/mcp",
      description: "Read Fathom's ISMS: risks, controls, documents, tasks, audits and vulnerabilities.",
    },
    health: "/healthz",
  });
}

// ------------------------------------------------------------------------------------------------- services

/** Inventory from every system that provides inventory.sbom@1, one SBOM per provider. */
class AtriumSbomSource implements SbomSource {
  readonly id = "atrium";
  readonly name = "Atrium (inventory.sbom@1)";
  readonly url = null;
  constructor(private readonly client: ReturnType<typeof atriumClient>) {}
  async fetch(): Promise<{ sboms: SourcedSbom[]; errors: string[] }> {
    const sboms: SourcedSbom[] = [];
    const errors: string[] = [];
    for (const p of await this.client.providers("inventory.sbom@1")) {
      try {
        const res = await this.client.call("inventory.sbom@1", {
          provider: p.id,
          init: { signal: AbortSignal.timeout(120_000) },
        });
        if (!res.ok) throw new Error(`answered ${res.status}`);
        sboms.push({ id: p.id, name: p.name, sbom: await res.json() });
      } catch (e) {
        errors.push(`${p.name}: ${(e as Error).message}`);
      }
    }
    return { sboms, errors };
  }
}

const SEVERITY = { info: "info", warning: "high", critical: "critical" } as const;

/** Sends Fathom's notifications to Atrium (notify@1), which delivers them to its notification centre and channels. */
class AtriumNotifier implements Notifier {
  channels = async () => ["atrium"];
  constructor(private readonly client: ReturnType<typeof atriumClient>) {}
  async notify(n: Notification): Promise<void> {
    await this.client.notify({
      title: n.title.slice(0, 200),
      body: n.lines.join("\n").slice(0, 4000) || undefined,
      severity: SEVERITY[n.severity],
      link: n.href,
      dedupeKey: `${n.title}|${n.lines.join("|")}`.slice(0, 200),
    });
  }
}

/** Sends to every notifier; fails only when all of them fail. */
export class FanOutNotifier implements Notifier {
  constructor(private readonly all: Notifier[]) {}
  async channels(): Promise<string[]> {
    return (await Promise.all(this.all.map((n) => n.channels()))).flat();
  }
  async notify(n: Notification): Promise<void> {
    const r = await Promise.allSettled(this.all.map((x) => x.notify(n)));
    const failed = r.filter((x): x is PromiseRejectedResult => x.status === "rejected");
    if (failed.length === r.length && failed.length) throw failed[0]!.reason;
  }
}

/**
 * Kernel services that come from Atrium: events, notifications and (without ARCHLENS_URL) the inventory. Empty unless
 * ATRIUM_URL and ATRIUM_CLIENT_SECRET are set.
 */
export function atriumServices(
  cfg: ServerConfig,
  options: { fetch?: typeof fetch } = {},
): { events?: EventSink; notifier?: Notifier; sbomSource?: SbomSource } {
  if (!cfg.atrium.enabled || !cfg.atrium.clientSecret) return {};
  const client = atriumClient(cfg.atrium, SYSTEM_ID, options);
  return {
    events: { emit: async (type, data, o) => void (await client.emit(`${SYSTEM_ID}.${type}@1`, data, o)) },
    notifier: new AtriumNotifier(client),
    ...(cfg.archlens ? {} : { sbomSource: new AtriumSbomSource(client) }),
  };
}

// ------------------------------------------------------------------------------------------------- MCP

/** Read operations that are not for AI clients: secrets, whole-database exports, session plumbing. */
const NOT_TOOLS = new Set([
  "auth.me",
  "backup.export",
  "ops.list",
  "branding.get",
  "mail.get",
  "auditLog.verify",
]);

/** Fathom's read operations as MCP tools (`risk.list` → `risk_list`), limited to what the person may read. */
export function mcpTools(kernel: Kernel, actor: Actor): McpTool<Actor>[] {
  const tools: McpTool<Actor>[] = [];
  for (const op of kernel.ops.values() as Iterable<OpDef>) {
    if (op.method !== "GET" || op.mutates || NOT_TOOLS.has(op.name) || op.permission === null) continue;
    if (op.module && !kernel.isEnabled(op.module)) continue;
    if (op.permission && !can(actor, op.permission)) continue;
    let schema: Record<string, unknown> = { type: "object" };
    try {
      schema = z.toJSONSchema(op.input as z.ZodType, { unrepresentable: "any" }) as Record<string, unknown>;
    } catch {
      /* keep the open schema */
    }
    const { $schema: _drop, ...inputSchema } = schema;
    tools.push({
      name: op.name.replace(/\./g, "_"),
      description: `${op.summary ?? op.name} (Fathom operation ${op.name}, GET /api${op.path}).`,
      inputSchema: { ...(inputSchema as object), type: "object" } as McpTool<Actor>["inputSchema"],
      annotations: { readOnlyHint: true, openWorldHint: false },
      call: async (args, who) => JSON.stringify(await kernel.invoke(op.name, args, who)),
    });
  }
  return tools;
}

// ------------------------------------------------------------------------------------------------- attention

/** Steps in setting Fathom up: on the dashboard, but nothing to act on today. */
const SETUP_STEPS = new Set(["setup", "checklist", "owners", "clauses"]);
/** From here on a next action is overdue or has a deadline (see the modules' `nextActions`). */
const URGENT = 62;

/**
 * attention@1 from the dashboard's next actions: what is overdue or has a deadline. More than two of a kind become
 * one line, so a long backlog does not hide everything else on Atrium's home page.
 */
export function attentionItems(actions: NextAction[], limit: number) {
  const urgent = actions.filter((a) => a.priority >= URGENT && !SETUP_STEPS.has(a.id));
  const kinds = new Map<string, NextAction[]>();
  for (const a of urgent) {
    // Deadlines set by law stand on their own.
    const what = a.id.startsWith("task:") ? "Task" : a.title.split(": ")[0]!;
    const kind = a.priority >= 96 && !a.id.startsWith("task:") ? a.id : what;
    kinds.set(kind, [...(kinds.get(kind) ?? []), a]);
  }
  const severity = (p: number) => (p >= 96 ? "critical" : p >= 84 ? "high" : p >= 70 ? "medium" : "low");
  const nameOf = (a: NextAction) => a.title.slice(a.title.indexOf(": ") + (a.title.includes(": ") ? 2 : 1));
  return [...kinds.entries()]
    .flatMap(([kind, of]) =>
      of.length <= 2
        ? of.map((a) => ({ title: a.title, url: a.href, detail: a.detail, priority: a.priority }))
        : [
            {
              title: `${kind}: ${of.length} to look at`,
              url: of[0]!.href.replace(/\/[^/]+$/, "") || "/",
              detail:
                of.slice(0, 4).map(nameOf).join(", ") + (of.length > 4 ? ` and ${of.length - 4} more` : ""),
              priority: Math.max(...of.map((a) => a.priority)),
            },
          ],
    )
    .sort((x, y) => y.priority - x.priority)
    .slice(0, limit)
    .map(({ priority, ...i }) => ({
      ...i,
      title: i.title.slice(0, 200),
      detail: i.detail?.slice(0, 500),
      severity: severity(priority),
    }));
}

// ------------------------------------------------------------------------------------------------- incidents

/** incident.create@1's body (packages/contract/capabilities/incident.create@1.json in Atrium). */
const IncidentRecord = z.object({
  title: z.string().trim().min(1).max(200),
  severity: z.enum(["critical", "major", "minor"]),
  description: z.string().max(10_000).optional(),
  startedAt: z.iso.datetime({ offset: true }),
  acknowledgedAt: z.iso.datetime({ offset: true }).optional(),
  resolvedAt: z.iso.datetime({ offset: true }).optional(),
  services: z.array(z.string().max(200)).max(100).optional(),
  timeline: z
    .array(z.object({ at: z.iso.datetime({ offset: true }), text: z.string().max(2000) }))
    .max(500)
    .optional(),
  postmortem: z.string().max(100_000).optional(),
  source: z.object({
    system: z.string().min(1).max(64),
    ref: z.string().min(1).max(200),
    url: z.string().max(2000).optional(),
  }),
});
export type IncidentRecord = z.infer<typeof IncidentRecord>;

const INCIDENT_SEVERITY = { critical: "critical", major: "high", minor: "medium" } as const;
const OPEN = ["new", "investigating", "contained"];

/**
 * Creates or updates the incident for a record from another system. The first record fills in the incident; later
 * ones keep the timeline, the resolution and the postmortem current, and never undo what a person has changed (a
 * status moved on, a description or lessons written by hand).
 */
export async function recordIncident(kernel: Kernel, caller: string, rec: IncidentRecord) {
  if (!kernel.isEnabled("incidents"))
    throw Object.assign(new Error("The incidents module is turned off in Fathom"), { status: 409 });
  const actor: Actor = { ...SYSTEM_ACTOR, displayName: `${caller} (through Atrium)` };
  const timeline =
    rec.timeline?.map((t) => `${t.at.slice(0, 16).replace("T", " ")} UTC  ${t.text}`).join("\n") || null;
  const existing = (
    await kernel.store.table("incident").list({ source: rec.source.system, source_ref: rec.source.ref })
  )[0];
  if (!existing) {
    const row = await kernel.invoke<{ id: string }>(
      "incident.create",
      {
        title: rec.title,
        detected_at: rec.startedAt,
        severity: INCIDENT_SEVERITY[rec.severity],
        category: "availability",
        status: rec.resolvedAt ? "resolved" : rec.acknowledgedAt ? "investigating" : "new",
        description: rec.description ?? null,
        impact: rec.services?.length ? `Affected: ${rec.services.join(", ")}` : null,
        lessons_learned: rec.postmortem ?? null,
        source: rec.source.system,
        source_ref: rec.source.ref,
        source_url: rec.source.url ?? null,
        timeline,
      },
      actor,
    );
    return { id: row.id, created: true };
  }
  const patch: Record<string, unknown> = { id: existing.id, timeline };
  if (rec.resolvedAt && OPEN.includes(String(existing.status))) patch.status = "resolved";
  else if (rec.acknowledgedAt && existing.status === "new") patch.status = "investigating";
  if (rec.postmortem && !existing.lessons_learned) patch.lessons_learned = rec.postmortem;
  if (rec.source.url) patch.source_url = rec.source.url;
  await kernel.invoke("incident.update", patch, actor);
  return { id: String(existing.id), created: false };
}

// ------------------------------------------------------------------------------------------------- routes

export async function registerAtrium(
  app: FastifyInstance,
  kernel: Kernel,
  cfg: ServerConfig,
  options: {
    jwks?: Parameters<typeof verifyAtriumToken>[2]["jwks"];
    /** Why the last nightly backup failed, or null. */
    backupFailure?: () => string | null;
  } = {},
) {
  const manifest = fathomManifest(cfg);

  app.get(manifestPath, async (_req, reply) => {
    const r = manifestResponse(manifest);
    return reply.code(r.status).headers(r.headers).send(r.body);
  });
  app.post(
    confirmPath,
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const r = await confirmResponse(cfg.atrium, manifest, req.body);
      return reply.code(r.status).headers(r.headers).send(r.body);
    },
  );

  // MCP, called by Atrium's gateway on behalf of a person: their Fathom account (by e-mail), with the roles Atrium
  // gives them in Fathom. People without a Fathom account sign in once through Atrium first.
  const mcp = mcpServer<Actor>({
    name: "fathom",
    version: VERSION,
    instructions:
      "Fathom is an ISMS. Tools read risks, controls, documents, tasks, audits and vulnerabilities; they never change anything.",
    tools: (actor) => mcpTools(kernel, actor),
  });
  app.get("/mcp", async (_req, reply) =>
    reply
      .code(405)
      .header("allow", "POST")
      .send({ error: { code: "method_not_allowed", message: "Use POST (Streamable HTTP, JSON responses)" } }),
  );
  app.post("/mcp", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (req, reply) => {
    const unauthorized = (message: string) =>
      reply
        .code(401)
        .header("www-authenticate", 'Bearer error="invalid_token"')
        .send({ error: { code: "unauthenticated", message } });
    const bearer = /^Bearer (.+)$/i.exec(String(req.headers.authorization ?? ""))?.[1];
    if (!bearer) return unauthorized("A bearer token from Atrium is required");
    let person: { email?: string; roles: string[] } | undefined;
    try {
      person = (
        await verifyAtriumToken(cfg.atrium, bearer, {
          systemId: SYSTEM_ID,
          scope: "mcp",
          jwks: options.jwks,
          algorithms: TOKEN_SIGNING,
        })
      ).person;
    } catch (e) {
      if (e instanceof AtriumTokenError) return unauthorized(e.message);
      throw e;
    }
    if (!person?.email)
      return reply.code(403).send({
        error: {
          code: "no_person",
          message: "Fathom's tools run as a person; this token is not on anyone's behalf",
        },
      });
    const u = await kernel.store.table<UserRow>("app_user").find({ email: person.email.toLowerCase() });
    if (!u || !u.active)
      return reply.code(403).send({
        error: {
          code: "no_account",
          message: "No active Fathom account for this person. Open Fathom in Atrium once to create it.",
        },
      });
    const roles = person.roles.filter(isRole);
    if (!roles.length)
      return reply
        .code(403)
        .send({ error: { code: "no_role", message: "This person has no role in Fathom" } });
    const r = await mcp.handle(req.body, { ...actorFromUser(u), roles });
    return reply.code(r.status).headers(r.headers).send(r.body);
  });

  /** The person Atrium asks for: with an active account and a role in Fathom, or nobody. Null: already answered. */
  const personFor = async (
    req: FastifyRequest,
    reply: FastifyReply,
    scope: string,
  ): Promise<{ actor: Actor | null } | null> => {
    const bearer = /^Bearer (.+)$/i.exec(String(req.headers.authorization ?? ""))?.[1];
    let person: { email?: string; roles: string[] } | undefined;
    try {
      if (!bearer) throw new AtriumTokenError("A bearer token from Atrium is required");
      person = (
        await verifyAtriumToken(cfg.atrium, bearer, {
          systemId: SYSTEM_ID,
          scope,
          jwks: options.jwks,
          algorithms: TOKEN_SIGNING,
        })
      ).person;
    } catch (e) {
      if (!(e instanceof AtriumTokenError)) throw e;
      await reply
        .code(401)
        .header("www-authenticate", 'Bearer error="invalid_token"')
        .send({ error: { code: "unauthenticated", message: e.message } });
      return null;
    }
    const u = person?.email
      ? await kernel.store.table<UserRow>("app_user").find({ email: person.email.toLowerCase() })
      : null;
    const roles = (person?.roles ?? []).filter(isRole);
    return { actor: u && u.active && roles.length ? { ...actorFromUser(u), roles } : null };
  };
  const limitOf = (req: FastifyRequest, fallback: number) =>
    Math.min(50, Math.max(1, Number((req.query as { limit?: string }).limit) || fallback));

  // search@1: Atrium's search, run as the person: each area's own list operation decides what they may see.
  app.get("/api/atrium/search", async (req, reply) => {
    const who = await personFor(req, reply, "search");
    if (!who) return reply;
    const q = String((req.query as { q?: string }).q ?? "").trim();
    if (!q || q.length > 200)
      return reply
        .code(400)
        .send({ error: { code: "validation", message: "q must be 1 to 200 characters" } });
    if (!who.actor) return { results: [] };
    reply.header("cache-control", "private, max-age=30");
    const { results } = await kernel.invoke<{ results: RecordHit[] }>(
      "records.search",
      { q, limit: limitOf(req, 10) },
      who.actor,
    );
    return { results: results.map(({ href, ...r }) => ({ ...r, url: `${cfg.publicUrl ?? ""}${href}` })) };
  });

  // attention@1: what is overdue or has a deadline, for Atrium's home page.
  app.get("/api/atrium/attention", async (req, reply) => {
    const who = await personFor(req, reply, "attention");
    if (!who) return reply;
    if (!who.actor) return { items: [] };
    const { actions } = await kernel.invoke<{ actions: NextAction[] }>("dashboard.get", {}, who.actor);
    const failed = who.actor.roles.includes("admin") ? options.backupFailure?.() : null;
    const items = [
      ...(failed
        ? [
            {
              title: "The nightly backup failed",
              url: "/admin/data",
              severity: "high",
              detail: failed.slice(0, 500),
            },
          ]
        : []),
      ...attentionItems(actions, limitOf(req, 20)),
    ];
    return { items: items.slice(0, limitOf(req, 20)) };
  });

  // incident.create@1: another system (an uptime monitor) records an incident.
  app.post(
    "/api/atrium/incidents",
    { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const bearer = /^Bearer (.+)$/i.exec(String(req.headers.authorization ?? ""))?.[1];
      let caller: string;
      try {
        if (!bearer) throw new AtriumTokenError("A bearer token from Atrium is required");
        caller = (
          await verifyAtriumToken(cfg.atrium, bearer, {
            systemId: SYSTEM_ID,
            scope: "incident:write",
            jwks: options.jwks,
            algorithms: TOKEN_SIGNING,
          })
        ).caller;
      } catch (e) {
        if (e instanceof AtriumTokenError)
          return reply
            .code(401)
            .header("www-authenticate", 'Bearer error="invalid_token"')
            .send({ error: { code: "unauthenticated", message: e.message } });
        throw e;
      }
      const parsed = IncidentRecord.safeParse(req.body);
      if (!parsed.success) {
        const i = parsed.error.issues[0]!;
        return reply
          .code(400)
          .send({ error: { code: "validation", message: `${i.path.join(".") || "body"}: ${i.message}` } });
      }
      try {
        const r = await recordIncident(kernel, caller, parsed.data);
        return reply.code(r.created ? 201 : 200).send({ ...r, url: `${cfg.publicUrl}/incidents/${r.id}` });
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (status === 409)
          return reply.code(409).send({ error: { code: "module_disabled", message: (e as Error).message } });
        throw e;
      }
    },
  );

  // Events from Atrium. A changed architecture landscape refreshes the inventory and checks it (at most every 5 minutes).
  let pending: NodeJS.Timeout | null = null;
  let lastRound = 0;
  const watchSoon = () => {
    if (
      pending ||
      !kernel.service("sbomSource") ||
      !kernel.service("vulnFeed") ||
      !kernel.isEnabled("vulnerabilities")
    )
      return;
    const wait = Math.max(30_000, lastRound + 5 * 60_000 - Date.now());
    pending = setTimeout(() => {
      pending = null;
      lastRound = Date.now();
      runVulnerabilityWatch(kernel).catch((e: Error) =>
        app.log.warn(`CVE watch after an architecture change failed: ${e.message}`),
      );
    }, wait);
    pending.unref();
  };
  app.addHook("onClose", async () => {
    if (pending) clearTimeout(pending);
  });
  await app.register(async (scope) => {
    scope.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) =>
      done(null, body),
    );
    scope.addContentTypeParser("application/cloudevents+json", { parseAs: "string" }, (_req, body, done) =>
      done(null, body),
    );
    scope.post("/api/atrium/events", async (req, reply) => {
      let event: { id: string; type: string };
      try {
        event = await verifyAtriumEvent(
          cfg.atrium,
          { authorization: req.headers.authorization, body: String(req.body ?? "") },
          { systemId: SYSTEM_ID, jwks: options.jwks, algorithms: TOKEN_SIGNING },
        );
      } catch (e) {
        if (e instanceof AtriumTokenError)
          return reply.code(401).send({ error: { code: "unauthenticated", message: e.message } });
        throw e;
      }
      if (event.type === "archlens.landscape.changed@1") watchSoon();
      return { ok: true };
    });
  });

  app.addHook("onListen", async () => {
    if (cfg.atrium.connectToken)
      void registerWithAtrium(cfg.atrium, manifest, { log: (m) => app.log.info(`[atrium] ${m}`) });
  });
}

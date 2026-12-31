import { z } from "zod";
import { sha256Hex, verifyAuditChain, diffObjects } from "../audit.js";
import { defineOp, type ModuleManifest, type OpContext } from "../kernel.js";
import { ROLES, type Actor, type ExperienceMode, type Role } from "../rbac.js";
import type { Row } from "../store.js";
import { AppError, newId, notFound, nowIso } from "../util.js";
import { hashRecoveryCode, newRecoveryCodes, newTotpSecret, otpauthUri, verifyTotp } from "../totp.js";
import { namesIn } from "./links.js";

export interface UserRow extends Row {
  email: string;
  display_name: string;
  password_hash: string | null;
  roles: Role[];
  experience_mode: ExperienceMode;
  locale: string | null;
  active: boolean;
  totp_secret?: string | null;
  totp_enabled?: boolean | null;
  totp_last_step?: number | null;
  recovery_codes?: string[] | null;
  oidc_subject?: string | null;
  last_login_at?: string | null;
}

export const publicUser = (u: UserRow) => ({
  id: u.id,
  email: u.email,
  displayName: u.display_name,
  roles: u.roles,
  experienceMode: u.experience_mode,
  locale: u.locale,
  active: u.active,
  mfaEnabled: !!u.totp_enabled,
  sso: !!u.oidc_subject,
  lastLoginAt: u.last_login_at ?? null,
});

export const actorFromUser = (u: UserRow): Actor => ({
  userId: u.id,
  displayName: u.display_name,
  roles: u.roles,
  experienceMode: u.experience_mode,
});

const randomToken = (bytes = 32) => {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
};

export const SESSION_TTL_MS = 1000 * 60 * 60 * 12;

/** Resolve a session token (cookie) to an actor. Used by the server. */
export async function actorForSession(
  ctx: OpContext,
  token: string,
): Promise<{ actor: Actor; csrf: string } | null> {
  const s = await ctx.store.table("app_session").find({ token_hash: sha256Hex(token) });
  if (!s || Date.parse(String(s.expires_at)) < Date.now()) return null;
  const u = await ctx.store.table<UserRow>("app_user").get(String(s.user_id));
  if (!u || !u.active) return null;
  return { actor: actorFromUser(u), csrf: String(s.csrf_token) };
}

const dummyHashes = new WeakMap<object, Promise<string>>();
function dummyHash(h: { hash(p: string): Promise<string> }): Promise<string> {
  let p = dummyHashes.get(h);
  if (!p) dummyHashes.set(h, (p = h.hash("fathom-timing-equaliser")));
  return p;
}

/** Creates a session for a user who has already been authenticated (password, password+TOTP or OIDC). */
export async function createSession(
  ctx: OpContext,
  u: UserRow,
  method: string,
): Promise<{ token: string; csrf: string; user: ReturnType<typeof publicUser> }> {
  const token = randomToken();
  const csrf = randomToken(16);
  await ctx.store.table("app_session").insert(
    ctx.stamp(
      {
        id: newId(),
        user_id: u.id,
        token_hash: sha256Hex(token),
        csrf_token: csrf,
        auth_method: method,
        expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
      },
      true,
    ),
  );
  await ctx.store.table("app_session").deleteWhere({ user_id: u.id, expires_at: { lt: nowIso() } } as never);
  await ctx.store.table("app_user").update(u.id, { last_login_at: nowIso() });
  await ctx.audit("auth.login", "user", u.id, { method });
  return { token, csrf, user: publicUser(u) };
}

/** Verifies a TOTP code (rejecting replays of an already used step) or consumes a recovery code. */
async function checkSecondFactor(ctx: OpContext, u: UserRow, code: string): Promise<boolean> {
  if (/^\s*\d{6}\s*$/.test(code)) {
    const step = await verifyTotp(u.totp_secret!, code, { afterStep: u.totp_last_step ?? null });
    if (step === null) return false;
    await ctx.store.transaction((tx) => tx.table("app_user").update(u.id, { totp_last_step: step }));
    return true;
  }
  const h = hashRecoveryCode(code);
  const codes = u.recovery_codes ?? [];
  if (!codes.includes(h)) return false;
  await ctx.store.transaction(async (tx) => {
    await tx.table("app_user").update(u.id, { recovery_codes: codes.filter((c) => c !== h) });
    await ctx.kernel
      .context(tx, actorFromUser(u))
      .audit("auth.recovery_code_used", "user", u.id, { remaining: codes.length - 1 });
  });
  return true;
}

async function requirePassword(ctx: OpContext, u: UserRow, password: string): Promise<void> {
  const h = ctx.kernel.passwordHasher;
  if (!h) throw new AppError("not_supported", "Not available in this runtime", 400);
  if (!u.password_hash || !(await h.verify(u.password_hash, password)))
    throw new AppError("invalid_credentials", "Password is wrong", 400);
}

const roleSchema = z.enum(ROLES);
const experienceSchema = z.enum(["simple", "standard", "expert"]);

export const authOps = [
  defineOp({
    name: "auth.login",
    method: "POST",
    path: "/auth/login",
    permission: null,
    // Not one transaction: failed attempts must leave an audit entry even though the op throws.
    mutates: false,
    input: z.object({
      email: z.string().email(),
      password: z.string().min(1),
      code: z.string().max(64).optional(),
    }),
    async handler(ctx, { email, password, code }) {
      const hasher = ctx.kernel.passwordHasher;
      if (!hasher) throw new AppError("not_supported", "Password login not available in this runtime", 400);
      const u = await ctx.store.table<UserRow>("app_user").find({ email: email.toLowerCase() });
      // Unknown users still cost one hash verification, so response time does not reveal which emails exist.
      const ok =
        u?.password_hash && u.active
          ? await hasher.verify(u.password_hash, password)
          : (await hasher.verify(await dummyHash(hasher), password), false);
      const fail = async (reason: string, err: AppError) => {
        await ctx.store.transaction((tx) =>
          ctx.kernel.context(tx, null).audit("auth.login_failed", "user", u?.id ?? null, { email, reason }),
        );
        throw err;
      };
      if (!u || !ok)
        return fail("password", new AppError("invalid_credentials", "Invalid email or password", 401));
      if (u.totp_enabled && u.totp_secret) {
        // Second factor: only asked for after a correct password, so the challenge reveals nothing new.
        if (!code) throw new AppError("mfa_required", "Enter the code from your authenticator app", 401);
        const second = await checkSecondFactor(ctx, u, code);
        if (!second) return fail("mfa", new AppError("invalid_mfa_code", "The code is not valid", 401));
      }
      return ctx.store.transaction((tx) =>
        createSession(
          ctx.kernel.context(tx, actorFromUser(u)),
          u,
          u.totp_enabled ? "password+totp" : "password",
        ),
      );
    },
  }),
  defineOp({
    name: "auth.logout",
    method: "POST",
    path: "/auth/logout",
    input: z.object({ token: z.string().optional() }),
    async handler(ctx, { token }) {
      if (token) await ctx.store.table("app_session").deleteWhere({ token_hash: sha256Hex(token) });
      return { ok: true };
    },
  }),
  defineOp({
    name: "auth.me",
    method: "GET",
    path: "/auth/me",
    input: z.object({}),
    async handler(ctx) {
      const u = await ctx.store.table<UserRow>("app_user").get(ctx.actor!.userId);
      if (!u) throw notFound("User");
      const { can } = await import("../rbac.js");
      const perms = new Set<string>();
      for (const m of ctx.kernel.modules.values())
        for (const p of m.permissions) if (can(ctx.actor, p.id)) perms.add(p.id);
      for (const p of [
        "requirements.read",
        "requirements.write",
        "requirements.approve",
        "documents.read",
        "documents.write",
        "tasks.read",
        "tasks.write",
        "admin.modules",
        "admin.users",
        "admin.frameworks",
        "admin.audit",
        "admin.connectors",
      ])
        if (can(ctx.actor, p)) perms.add(p);
      return { ...publicUser(u), permissions: [...perms], runtime: ctx.kernel.runtime };
    },
  }),
  defineOp({
    name: "users.updateMe",
    method: "PUT",
    path: "/auth/me",
    input: z.object({
      experienceMode: experienceSchema.optional(),
      locale: z.string().optional(),
      displayName: z.string().min(1).optional(),
    }),
    async handler(ctx, i) {
      const patch: Record<string, unknown> = {};
      if (i.experienceMode) patch.experience_mode = i.experienceMode;
      if (i.locale) patch.locale = i.locale;
      if (i.displayName) patch.display_name = i.displayName;
      await ctx.store.table("app_user").update(ctx.actor!.userId, ctx.stamp(patch));
      return { ok: true };
    },
  }),
  defineOp({
    name: "users.changePassword",
    method: "POST",
    path: "/auth/password",
    input: z.object({ current: z.string(), next: z.string().min(10) }),
    async handler(ctx, { current, next }) {
      const h = ctx.kernel.passwordHasher;
      if (!h) throw new AppError("not_supported", "Not available in this runtime", 400);
      const u = await ctx.store.table<UserRow>("app_user").get(ctx.actor!.userId);
      if (!u?.password_hash || !(await h.verify(u.password_hash, current)))
        throw new AppError("invalid_credentials", "Current password is wrong", 400);
      await ctx.store.table("app_user").update(u.id, ctx.stamp({ password_hash: await h.hash(next) }));
      await ctx.store.table("app_session").deleteWhere({ user_id: u.id });
      await ctx.audit("user.password_change", "user", u.id);
      return { ok: true };
    },
  }),
  defineOp({
    name: "auth.mfa.begin",
    method: "POST",
    path: "/auth/mfa/begin",
    summary: "Start TOTP enrolment: returns a new secret and otpauth URI (not active until confirmed)",
    input: z.object({ password: z.string().min(1) }),
    async handler(ctx, { password }) {
      const u = await ctx.store.table<UserRow>("app_user").get(ctx.actor!.userId);
      if (!u) throw notFound("User");
      await requirePassword(ctx, u, password);
      if (u.totp_enabled)
        throw new AppError("mfa_already_enabled", "Two-step verification is already on", 409);
      const secret = newTotpSecret();
      await ctx.store
        .table("app_user")
        .update(u.id, ctx.stamp({ totp_secret: secret, totp_enabled: false, totp_last_step: null }));
      const { resolveBranding } = await import("../branding.js");
      return { secret, uri: otpauthUri(secret, u.email, (await resolveBranding(ctx)).name) };
    },
  }),
  defineOp({
    name: "auth.mfa.confirm",
    method: "POST",
    path: "/auth/mfa/confirm",
    summary: "Confirm TOTP enrolment with a current code; returns single-use recovery codes once",
    input: z.object({ code: z.string().regex(/^\s*\d{6}\s*$/) }),
    async handler(ctx, { code }) {
      const u = await ctx.store.table<UserRow>("app_user").get(ctx.actor!.userId);
      if (!u?.totp_secret || u.totp_enabled)
        throw new AppError("mfa_not_pending", "Start the set-up first", 409);
      const step = await verifyTotp(u.totp_secret, code);
      if (step === null)
        throw new AppError("invalid_mfa_code", "The code is not valid. Check the time on your phone.", 400);
      const codes = newRecoveryCodes();
      await ctx.store.table("app_user").update(
        u.id,
        ctx.stamp({
          totp_enabled: true,
          totp_last_step: step,
          recovery_codes: codes.map(hashRecoveryCode),
        }),
      );
      await ctx.audit("user.mfa_enable", "user", u.id);
      return { recoveryCodes: codes };
    },
  }),
  defineOp({
    name: "auth.mfa.disable",
    method: "POST",
    path: "/auth/mfa/disable",
    input: z.object({ password: z.string().min(1) }),
    async handler(ctx, { password }) {
      const u = await ctx.store.table<UserRow>("app_user").get(ctx.actor!.userId);
      if (!u) throw notFound("User");
      await requirePassword(ctx, u, password);
      await ctx.store
        .table("app_user")
        .update(
          u.id,
          ctx.stamp({ totp_secret: null, totp_enabled: false, totp_last_step: null, recovery_codes: null }),
        );
      await ctx.audit("user.mfa_disable", "user", u.id);
      return { ok: true };
    },
  }),
  defineOp({
    name: "auth.mfa.recoveryCodes",
    method: "POST",
    path: "/auth/mfa/recovery-codes",
    summary: "Replace all recovery codes",
    input: z.object({ password: z.string().min(1) }),
    async handler(ctx, { password }) {
      const u = await ctx.store.table<UserRow>("app_user").get(ctx.actor!.userId);
      if (!u?.totp_enabled) throw new AppError("mfa_not_enabled", "Two-step verification is off", 409);
      await requirePassword(ctx, u, password);
      const codes = newRecoveryCodes();
      await ctx.store
        .table("app_user")
        .update(u.id, ctx.stamp({ recovery_codes: codes.map(hashRecoveryCode) }));
      await ctx.audit("user.mfa_recovery_codes", "user", u.id);
      return { recoveryCodes: codes, remaining: codes.length };
    },
  }),
  defineOp({
    name: "users.resetMfa",
    method: "POST",
    path: "/users/:id/reset-mfa",
    permission: "admin.users",
    summary: "Turn off a user's two-step verification (lost phone); signs the user out",
    input: z.object({ id: z.string() }),
    async handler(ctx, { id }) {
      const u = await ctx.store.table<UserRow>("app_user").get(id);
      if (!u) throw notFound("User");
      await ctx.store
        .table("app_user")
        .update(
          id,
          ctx.stamp({ totp_secret: null, totp_enabled: false, totp_last_step: null, recovery_codes: null }),
        );
      await ctx.store.table("app_session").deleteWhere({ user_id: id });
      await ctx.audit("user.mfa_reset", "user", id);
      return { ok: true };
    },
  }),
  defineOp({
    name: "users.list",
    method: "GET",
    path: "/users",
    input: z.object({}),
    async handler(ctx) {
      return (
        await ctx.store.table<UserRow>("app_user").list({}, { orderBy: [{ column: "display_name" }] })
      ).map(publicUser);
    },
  }),
  defineOp({
    name: "users.create",
    method: "POST",
    path: "/users",
    permission: "admin.users",
    input: z.object({
      email: z.string().email(),
      displayName: z.string().min(1),
      roles: z.array(roleSchema).min(1),
      password: z.string().min(10).optional(),
      experienceMode: experienceSchema.default("standard"),
    }),
    async handler(ctx, i) {
      const repo = ctx.store.table<UserRow>("app_user");
      if (await repo.find({ email: i.email.toLowerCase() }))
        throw new AppError("duplicate", "Email already in use", 409);
      const h = ctx.kernel.passwordHasher;
      const row = ctx.stamp(
        {
          id: newId(),
          email: i.email.toLowerCase(),
          display_name: i.displayName,
          password_hash: i.password && h ? await h.hash(i.password) : null,
          roles: i.roles,
          experience_mode: i.experienceMode,
          locale: null,
          active: true,
        } as UserRow,
        true,
      );
      await repo.insert(row);
      await ctx.audit("user.create", "user", row.id, { email: row.email, roles: row.roles });
      return publicUser(row);
    },
  }),
  defineOp({
    name: "users.update",
    method: "PUT",
    path: "/users/:id",
    permission: "admin.users",
    input: z.object({
      id: z.string(),
      displayName: z.string().min(1).optional(),
      roles: z.array(roleSchema).min(1).optional(),
      active: z.boolean().optional(),
      password: z.string().min(10).optional(),
    }),
    async handler(ctx, i) {
      const repo = ctx.store.table<UserRow>("app_user");
      const before = await repo.get(i.id);
      if (!before) throw notFound("User");
      const patch: Record<string, unknown> = {};
      if (i.displayName) patch.display_name = i.displayName;
      if (i.roles) patch.roles = i.roles;
      if (i.active !== undefined) patch.active = i.active;
      if (i.password && ctx.kernel.passwordHasher)
        patch.password_hash = await ctx.kernel.passwordHasher.hash(i.password);
      if (i.id === ctx.actor!.userId && (i.active === false || (i.roles && !i.roles.includes("admin"))))
        throw new AppError("self_lockout", "You cannot remove your own admin access", 400);
      await repo.update(i.id, ctx.stamp(patch));
      if (i.active === false || i.password)
        await ctx.store.table("app_session").deleteWhere({ user_id: i.id });
      await ctx.audit("user.update", "user", i.id, diffObjects(before, { ...before, ...patch }));
      return publicUser({ ...before, ...patch } as UserRow);
    },
  }),
];

export interface OrgRow extends Row {
  name: string;
  scope_statement: string | null;
  scope_boundaries: { included?: string[]; excluded?: string[]; interfaces?: string[] } | null;
  settings: OrgSettings | null;
}

export interface OrgSettings {
  setupComplete?: boolean;
  template?: string;
  defaultDepth?: number;
  language?: string;
  companySize?: string;
  riskAppetite?: number;
  riskMatrixSize?: number;
}

export const ORG_ID = "00000000-0000-7000-8000-000000000001";

export async function getOrg(ctx: OpContext): Promise<OrgRow> {
  const repo = ctx.store.table<OrgRow>("organization");
  const org = await repo.get(ORG_ID);
  if (org) return org;
  const row = ctx.stamp(
    {
      id: ORG_ID,
      name: "My organisation",
      scope_statement: null,
      scope_boundaries: null,
      settings: {},
    } as OrgRow,
    true,
  );
  await repo.insert(row);
  return row;
}

export const orgOps = [
  defineOp({
    name: "org.get",
    method: "GET",
    path: "/org",
    permission: null,
    input: z.object({}),
    async handler(ctx) {
      const org = await ctx.store.table<OrgRow>("organization").get(ORG_ID);
      const users = await ctx.store.table("app_user").count();
      return {
        name: org?.name ?? null,
        scopeStatement: ctx.actor ? (org?.scope_statement ?? null) : null,
        scopeBoundaries: ctx.actor ? (org?.scope_boundaries ?? null) : null,
        settings: org?.settings ?? {},
        hasUsers: users > 0,
        runtime: ctx.kernel.runtime,
      };
    },
  }),
  defineOp({
    name: "org.update",
    method: "PUT",
    path: "/org",
    permission: "admin.org",
    input: z.object({
      name: z.string().min(1).optional(),
      scopeStatement: z.string().nullable().optional(),
      scopeBoundaries: z
        .object({
          included: z.array(z.string()).optional(),
          excluded: z.array(z.string()).optional(),
          interfaces: z.array(z.string()).optional(),
        })
        .nullable()
        .optional(),
      settings: z.record(z.string(), z.unknown()).optional(),
    }),
    async handler(ctx, i) {
      const org = await getOrg(ctx);
      const patch: Partial<OrgRow> = {};
      if (i.name) patch.name = i.name;
      if (i.scopeStatement !== undefined) patch.scope_statement = i.scopeStatement;
      if (i.scopeBoundaries !== undefined) patch.scope_boundaries = i.scopeBoundaries;
      if (i.settings) patch.settings = { ...(org.settings ?? {}), ...i.settings };
      await ctx.store.table("organization").update(ORG_ID, ctx.stamp(patch));
      await ctx.audit("org.update", "organization", ORG_ID, diffObjects(org, { ...org, ...patch }));
      return { ok: true };
    },
  }),
  /** First-run bootstrap of the initial admin in server mode. Only works while no user exists. */
  defineOp({
    name: "setup.bootstrap",
    method: "POST",
    path: "/setup/bootstrap",
    permission: null,
    input: z.object({
      email: z.string().email(),
      displayName: z.string().min(1),
      password: z.string().min(10),
      orgName: z.string().min(1),
    }),
    async handler(ctx, i) {
      if ((await ctx.store.table("app_user").count()) > 0)
        throw new AppError("already_bootstrapped", "Setup already done", 409);
      const h = ctx.kernel.passwordHasher;
      if (!h) throw new AppError("not_supported", "Not available in this runtime", 400);
      const org = await getOrg(ctx);
      await ctx.store.table("organization").update(org.id, { name: i.orgName });
      const row = ctx.stamp(
        {
          id: newId(),
          email: i.email.toLowerCase(),
          display_name: i.displayName,
          password_hash: await h.hash(i.password),
          roles: ["admin"],
          experience_mode: "simple",
          locale: null,
          active: true,
        } as UserRow,
        true,
      );
      await ctx.store.table("app_user").insert(row);
      await ctx.audit("setup.bootstrap", "user", row.id, { email: row.email });
      return publicUser(row);
    },
  }),
];

export const moduleOps = [
  defineOp({
    name: "modules.list",
    method: "GET",
    path: "/modules",
    input: z.object({}),
    async handler(ctx) {
      const out = [];
      for (const m of ctx.kernel.modules.values())
        out.push({
          id: m.id,
          version: m.version,
          displayName: m.displayName,
          description: m.description,
          category: m.category,
          core: !!m.core,
          enabled: ctx.kernel.isEnabled(m.id),
          dependsOn: m.dependsOn ?? [],
          permissions: m.permissions,
          settings: await ctx.moduleSettings(m.id),
          settingsSchema: m.settingsSchema ? z.toJSONSchema(m.settingsSchema) : null,
        });
      return out;
    },
  }),
  defineOp({
    name: "modules.setEnabled",
    method: "PUT",
    path: "/modules/:id/enabled",
    permission: "admin.modules",
    mutates: false, // kernel handles its own transaction + migrations
    input: z.object({ id: z.string(), enabled: z.boolean(), withDependencies: z.boolean().optional() }),
    handler: (ctx, i) =>
      ctx.kernel.setEnabled(i.id, i.enabled, ctx.actor!, { withDependencies: i.withDependencies }),
  }),
  defineOp({
    name: "modules.updateSettings",
    method: "PUT",
    path: "/modules/:id/settings",
    permission: "admin.modules",
    input: z.object({ id: z.string(), settings: z.record(z.string(), z.unknown()) }),
    async handler(ctx, { id, settings }) {
      const m: ModuleManifest | undefined = ctx.kernel.modules.get(id);
      if (!m) throw notFound("Module");
      const parsed = m.settingsSchema ? m.settingsSchema.parse(settings) : settings;
      await ctx.store.table("module_state").update(id, ctx.stamp({ settings: parsed }));
      await ctx.audit("module.settings", "module", id, parsed);
      return parsed;
    },
  }),
];

export const auditOps = [
  defineOp({
    name: "auditLog.list",
    method: "GET",
    path: "/audit",
    permission: "admin.audit",
    input: z.object({
      entityType: z.string().optional(),
      entityId: z.string().optional(),
      limit: z.coerce.number().int().max(500).default(100),
      offset: z.coerce.number().int().default(0),
    }),
    async handler(ctx, i) {
      const where: Record<string, unknown> = {};
      if (i.entityType) where.entity_type = i.entityType;
      if (i.entityId) where.entity_id = i.entityId;
      const rows = await ctx.store
        .table("audit_log")
        .list(where, { orderBy: [{ column: "seq", direction: "desc" }], limit: i.limit, offset: i.offset });
      const users = new Map(
        (await ctx.store.table("app_user").list()).map((u) => [u.id, String(u.display_name)]),
      );
      return rows.map((r) => ({
        ...r,
        actorName: r.actor ? (users.get(String(r.actor)) ?? "System") : "Anonymous",
      }));
    },
  }),
  defineOp({
    name: "auditLog.history",
    method: "GET",
    path: "/audit/entity",
    input: z.object({ entityType: z.string(), entityId: z.string() }),
    async handler(ctx, i) {
      const rows = await ctx.store
        .table("audit_log")
        .list(
          { entity_type: i.entityType, entity_id: i.entityId },
          { orderBy: [{ column: "seq", direction: "desc" }], limit: 50 },
        );
      const users = new Map(
        (await ctx.store.table("app_user").list()).map((u) => [u.id, String(u.display_name)]),
      );
      // Values name records by id; the history on a page shows their titles.
      const texts = rows.map((r) => (typeof r.diff === "string" ? r.diff : JSON.stringify(r.diff ?? "")));
      const names = await namesIn(ctx, texts);
      return rows.map((r, n) => ({
        ...r,
        actorName: r.actor ? (users.get(String(r.actor)) ?? "System") : "Anonymous",
        names: Object.fromEntries(Object.entries(names).filter(([id]) => texts[n]!.includes(id))),
      }));
    },
  }),
  defineOp({
    name: "auditLog.verify",
    method: "GET",
    path: "/audit/verify",
    permission: "admin.audit",
    input: z.object({}),
    handler: (ctx) => verifyAuditChain(ctx.store),
  }),
];

const taskInput = z.object({
  title: z.string().min(1),
  description: z.string().nullable().optional(),
  dueAt: z.string().nullable().optional(),
  assigneeId: z.string().nullable().optional(),
  status: z.enum(["open", "in_progress", "done"]).default("open"),
  sourceType: z.string().nullable().optional(),
  sourceId: z.string().nullable().optional(),
  recurrenceMonths: z.number().int().min(1).max(60).nullable().optional(),
});

const taskRow = (i: Partial<z.infer<typeof taskInput>>) => {
  const r: Record<string, unknown> = {};
  if (i.title !== undefined) r.title = i.title;
  if (i.description !== undefined) r.description = i.description;
  if (i.dueAt !== undefined) r.due_at = i.dueAt;
  if (i.assigneeId !== undefined) r.assignee_id = i.assigneeId;
  if (i.status !== undefined) r.status = i.status;
  if (i.sourceType !== undefined) r.source_type = i.sourceType;
  if (i.sourceId !== undefined) r.source_id = i.sourceId;
  if (i.recurrenceMonths !== undefined) r.recurrence_months = i.recurrenceMonths;
  return r;
};

export const taskOps = [
  defineOp({
    name: "tasks.list",
    method: "GET",
    path: "/tasks",
    permission: "tasks.read",
    input: z.object({
      mine: z.coerce.boolean().optional(),
      sourceType: z.string().optional(),
      sourceId: z.string().optional(),
    }),
    async handler(ctx, i) {
      const where: Record<string, unknown> = {};
      if (i.mine) where.assignee_id = ctx.actor!.userId;
      if (i.sourceType) where.source_type = i.sourceType;
      if (i.sourceId) where.source_id = i.sourceId;
      return ctx.store.table("task").list(where, { orderBy: [{ column: "due_at" }] });
    },
  }),
  defineOp({
    name: "tasks.get",
    method: "GET",
    path: "/tasks/:id",
    permission: "tasks.read",
    input: z.object({ id: z.string() }),
    async handler(ctx, { id }) {
      const t = await ctx.store.table("task").get(id);
      if (!t) throw notFound("Task");
      return t;
    },
  }),
  defineOp({
    name: "tasks.create",
    method: "POST",
    path: "/tasks",
    permission: "tasks.write",
    input: taskInput,
    async handler(ctx, i) {
      const row = ctx.stamp({ id: newId(), ...taskRow(i) } as Row, true);
      await ctx.store.table("task").insert(row);
      await ctx.audit("task.create", "task", row.id, { title: i.title });
      return row;
    },
  }),
  defineOp({
    name: "tasks.update",
    method: "PUT",
    path: "/tasks/:id",
    permission: "tasks.write",
    input: taskInput.partial().extend({ id: z.string() }),
    async handler(ctx, { id, ...i }) {
      const repo = ctx.store.table("task");
      const before = await repo.get(id);
      if (!before) throw notFound("Task");
      const patch = taskRow(i);
      await repo.update(id, ctx.stamp(patch));
      // recurring tasks spawn their next occurrence when completed
      if (i.status === "done" && before.status !== "done" && before.recurrence_months) {
        const { addMonths } = await import("../util.js");
        const base = (before.due_at as string | null) ?? nowIso();
        await repo.insert(
          ctx.stamp(
            {
              ...before,
              id: newId(),
              status: "open",
              due_at: addMonths(base, Number(before.recurrence_months)),
            },
            true,
          ),
        );
      }
      await ctx.audit("task.update", "task", id, diffObjects(before, { ...before, ...patch }));
      return { ...before, ...patch };
    },
  }),
  defineOp({
    name: "tasks.delete",
    method: "DELETE",
    path: "/tasks/:id",
    permission: "tasks.write",
    input: z.object({ id: z.string() }),
    async handler(ctx, { id }) {
      await ctx.store.table("task").delete(id);
      await ctx.audit("task.delete", "task", id);
      return { ok: true };
    },
  }),
];

/** Tables included in JSON backup (demo export/import). */
export async function exportAll(ctx: OpContext): Promise<Record<string, Row[]>> {
  const out: Record<string, Row[]> = {};
  const tables = new Set<string>([
    "organization",
    "app_user",
    "module_state",
    "audit_log",
    "framework",
    "requirement_node",
    "requirement_state",
    "depth_rule",
    "mapping",
    "document",
    "external_ref",
    "link",
    "task",
    "connector_config",
    "checklist_item",
  ]);
  for (const m of ctx.kernel.enabledModules())
    for (const mig of m.migrations)
      for (const op of mig.ops) if (op.op === "createTable") tables.add(op.table.name);
  for (const t of tables)
    out[t] = (await ctx.store.table(t).list()).map((r) =>
      t === "app_user" ? { ...r, password_hash: null } : r,
    );
  return out;
}

export const backupOps = [
  defineOp({
    name: "backup.export",
    method: "GET",
    path: "/backup",
    permission: "admin.backup",
    input: z.object({}),
    async handler(ctx) {
      return { format: "fathom-backup", version: 1, exportedAt: nowIso(), tables: await exportAll(ctx) };
    },
  }),
  defineOp({
    name: "backup.import",
    method: "POST",
    path: "/backup",
    permission: "admin.backup",
    input: z.object({
      format: z.literal("fathom-backup"),
      version: z.literal(1),
      tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
    }),
    async handler(ctx, { tables }) {
      if (ctx.kernel.runtime !== "local")
        throw new AppError("not_supported", "Backup import is only available in the demo runtime", 400);
      for (const [t, rows] of Object.entries(tables)) {
        if (!ctx.kernel.schema.has(t)) continue;
        const repo = ctx.store.table(t);
        await repo.deleteWhere({});
        if (rows.length) await repo.insertMany(rows as Row[]);
      }
      return { ok: true };
    },
  }),
];

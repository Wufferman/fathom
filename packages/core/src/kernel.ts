import { z } from "zod";
import { appendAudit } from "./audit.js";
import { StaticConnectorHub, type ConnectorHub, type PasswordHasher } from "./connectors.js";
import { assertCan, type Actor } from "./rbac.js";
import { SchemaRegistry, type Migration } from "./schema.js";
import type { MigrationRunner, Row, Store } from "./store.js";
import { coreMigrations, CORE_MODULE_ID } from "./tables.js";
import { AppError, newId, nowIso } from "./util.js";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface OpContext {
  store: Store;
  actor: Actor | null;
  kernel: Kernel;
  /** Writes a hash-chained audit entry inside the current transaction. */
  audit(action: string, entityType: string, entityId: string | null, diff?: unknown): Promise<void>;
  /** Fills created_/updated_ columns. */
  stamp<T extends Record<string, unknown>>(row: T, isNew?: boolean): T;
  /** Invoke another op with the same actor and transaction. */
  call<O = unknown>(op: string, input: unknown): Promise<O>;
  /** Validated module settings, read within the current transaction. */
  moduleSettings(moduleId: string): Promise<Record<string, unknown>>;
}

export interface OpDef<I = any, O = any> {
  name: string;
  method: HttpMethod;
  path: string;
  input: z.ZodType<I>;
  /** null = public (no session required); undefined = any logged-in user. */
  permission?: string | null;
  mutates?: boolean;
  /** Calls a minute from one address over HTTP, where the general limit is too generous (public operations). */
  rateLimit?: number;
  /** Filled in by the kernel from the owning manifest. */
  module?: string;
  summary?: string;
  handler(ctx: OpContext, input: I): Promise<O>;
}

export function defineOp<I, O>(op: OpDef<I, O>): OpDef<I, O> {
  return op;
}

export interface NextAction {
  id: string;
  title: string;
  detail?: string;
  /** Higher sorts first. 0..100 */
  priority: number;
  href: string;
  module: string;
}

export interface ReviewInput {
  /** ISO 27001 9.3.2 input key, e.g. "c_changes", "d_feedback_nonconformities" */
  key: string;
  title: string;
  items: { label: string; value?: string | number; href?: string }[];
}

export interface PermissionDef {
  id: string;
  description: string;
}

export interface ModuleManifest {
  id: string;
  version: string;
  displayName: string;
  description: string;
  category: "core" | "governance" | "risk" | "operations" | "assurance" | "integration";
  core?: boolean;
  defaultEnabled?: boolean;
  dependsOn?: { id: string; optional?: boolean }[];
  migrations: Migration[];
  permissions: PermissionDef[];
  settingsSchema?: z.ZodObject<any>;
  ops?: OpDef[];
  /** Entity types this module contributes to the generic link graph (e.g. "risk"). */
  linkTypes?: { type: string; table: string; titleColumn: string; href: string }[];
  seed?(ctx: SeedContext): Promise<void>;
  onEnable?(ctx: OpContext): Promise<void>;
  /** MUST NOT delete data. */
  onDisable?(ctx: OpContext): Promise<void>;
  nextActions?(ctx: OpContext): Promise<NextAction[]>;
  reviewInputs?(ctx: OpContext): Promise<ReviewInput[]>;
  /** Counts shown on the dashboard. */
  metrics?(
    ctx: OpContext,
  ): Promise<{ key: string; label: string; value: number; tone?: "ok" | "warn" | "bad"; href?: string }[]>;
}

export interface SeedContext {
  store: Store;
  kernel: Kernel;
  actor: Actor;
  call<O = unknown>(op: string, input: unknown): Promise<O>;
  /** Ids of created demo entities by key, shared across module seeds. */
  refs: Map<string, string>;
}

export interface ModuleStateRow extends Row {
  enabled: boolean;
  settings: Record<string, unknown> | null;
}

export interface KernelOptions {
  store: Store;
  migrator: MigrationRunner;
  modules: ModuleManifest[];
  /** Modules enabled on first boot (otherwise manifest.defaultEnabled). */
  initialEnabled?: string[];
  passwordHasher?: PasswordHasher;
  connectors?: ConnectorHub;
  /** "server" or "local" (browser demo). */
  runtime?: "server" | "local";
  /** Runtime-provided services for modules (e.g. "vulnFeed"), keyed by name. Modules must tolerate absence. */
  services?: Record<string, unknown>;
}

export const SYSTEM_ACTOR: Actor = {
  userId: "00000000-0000-7000-8000-000000000000",
  displayName: "System",
  roles: ["admin"],
  experienceMode: "expert",
};

export class Kernel {
  readonly store: Store;
  readonly migrator: MigrationRunner;
  readonly schema = new SchemaRegistry();
  readonly modules = new Map<string, ModuleManifest>();
  readonly ops = new Map<string, OpDef>();
  private enabled = new Map<string, boolean>();
  private initialEnabled?: string[];
  readonly passwordHasher?: PasswordHasher;
  readonly connectors: ConnectorHub;
  readonly runtime: "server" | "local";
  private readonly services: Record<string, unknown>;

  constructor(opts: KernelOptions) {
    this.store = opts.store;
    this.passwordHasher = opts.passwordHasher;
    this.connectors = opts.connectors ?? new StaticConnectorHub();
    this.services = opts.services ?? {};
    this.runtime = opts.runtime ?? "server";
    this.migrator = opts.migrator;
    this.initialEnabled = opts.initialEnabled;
    this.schema.addMigrations(coreMigrations);
    for (const m of opts.modules) this.register(m);
  }

  private register(m: ModuleManifest): void {
    if (this.modules.has(m.id)) throw new Error(`Duplicate module ${m.id}`);
    this.modules.set(m.id, m);
    this.schema.addMigrations(m.migrations);
    for (const op of m.ops ?? []) {
      if (this.ops.has(op.name)) throw new Error(`Duplicate op ${op.name}`);
      this.ops.set(op.name, { ...op, module: m.id });
    }
  }

  /** Run core migrations, sync module_state, migrate enabled modules. Idempotent. */
  /** A runtime-provided service, or undefined when this runtime does not offer it. */
  service<T>(name: string): T | undefined {
    return this.services[name] as T | undefined;
  }

  async init(): Promise<void> {
    await this.migrator.apply(CORE_MODULE_ID, coreMigrations);
    const states = this.store.table<ModuleStateRow>("module_state");
    const existing = new Map((await states.list()).map((r) => [r.id, r]));
    const firstBoot = existing.size === 0;
    for (const m of this.modules.values()) {
      let row = existing.get(m.id);
      if (!row) {
        const enabled =
          !!m.core ||
          (firstBoot && this.initialEnabled ? this.initialEnabled.includes(m.id) : !!m.defaultEnabled);
        row = { id: m.id, enabled, settings: null, created_at: nowIso(), updated_at: nowIso() };
        await states.insert(row);
      }
      if (m.core && !row.enabled) {
        await states.update(m.id, { enabled: true });
        row.enabled = true;
      }
      this.enabled.set(m.id, row.enabled);
      if (row.enabled) await this.migrator.apply(m.id, m.migrations);
    }
  }

  isEnabled(moduleId: string): boolean {
    if (moduleId === CORE_MODULE_ID) return true;
    return this.enabled.get(moduleId) ?? false;
  }

  enabledModules(): ModuleManifest[] {
    return [...this.modules.values()].filter((m) => this.isEnabled(m.id));
  }

  async moduleSettings(moduleId: string, store: Store = this.store): Promise<Record<string, unknown>> {
    const m = this.modules.get(moduleId);
    const row = await store.table<ModuleStateRow>("module_state").get(moduleId);
    const raw = row?.settings ?? {};
    return m?.settingsSchema ? m.settingsSchema.parse(raw) : raw;
  }

  /** Throws dependency_required listing missing modules unless withDependencies is true. */
  async setEnabled(
    moduleId: string,
    enabled: boolean,
    actor: Actor,
    opts: { withDependencies?: boolean } = {},
  ): Promise<{ changed: string[] }> {
    const m = this.modules.get(moduleId);
    if (!m) throw new AppError("not_found", `Unknown module ${moduleId}`, 404);
    if (m.core && !enabled) throw new AppError("core_module", "Core modules cannot be disabled", 400);
    const changed: string[] = [];
    if (enabled) {
      const missing = this.missingDependencies(moduleId);
      if (missing.length && !opts.withDependencies)
        throw new AppError("dependency_required", `Requires: ${missing.join(", ")}`, 409, { missing });
      for (const dep of missing) changed.push(...(await this.setEnabled(dep, true, actor, opts)).changed);
    } else {
      const dependents = [...this.modules.values()].filter(
        (o) => this.isEnabled(o.id) && o.dependsOn?.some((d) => d.id === moduleId && !d.optional),
      );
      if (dependents.length)
        throw new AppError(
          "has_dependents",
          `Disable first: ${dependents.map((d) => d.id).join(", ")}`,
          409,
          { dependents: dependents.map((d) => d.id) },
        );
    }
    if (this.isEnabled(moduleId) === enabled) return { changed };
    if (enabled) await this.migrator.apply(moduleId, m.migrations);
    await this.store.transaction(async (tx) => {
      await tx
        .table<ModuleStateRow>("module_state")
        .update(moduleId, { enabled, updated_at: nowIso(), updated_by: actor.userId });
      await appendAudit(tx, {
        actor: actor.userId,
        action: enabled ? "module.enable" : "module.disable",
        entityType: "module",
        entityId: moduleId,
      });
    });
    this.enabled.set(moduleId, enabled);
    const ctx = this.context(this.store, actor);
    if (enabled) await m.onEnable?.(ctx);
    else await m.onDisable?.(ctx);
    changed.push(moduleId);
    return { changed };
  }

  missingDependencies(moduleId: string, seen = new Set<string>()): string[] {
    const m = this.modules.get(moduleId);
    if (!m || seen.has(moduleId)) return [];
    seen.add(moduleId);
    const out: string[] = [];
    for (const d of m.dependsOn ?? []) {
      if (d.optional || this.isEnabled(d.id)) continue;
      if (!this.modules.has(d.id))
        throw new AppError("unknown_dependency", `Unknown dependency ${d.id}`, 500);
      for (const x of this.missingDependencies(d.id, seen)) if (!out.includes(x)) out.push(x);
      if (!out.includes(d.id)) out.push(d.id);
    }
    return out;
  }

  context(store: Store, actor: Actor | null): OpContext {
    const ctx: OpContext = {
      store,
      actor,
      kernel: this,
      audit: async (action, entityType, entityId, diff) => {
        await appendAudit(store, { actor: actor?.userId ?? null, action, entityType, entityId, diff });
      },
      stamp: (row, isNew = false) => {
        const now = nowIso();
        const out: Record<string, unknown> = { ...row, updated_at: now, updated_by: actor?.userId ?? null };
        if (isNew) {
          out.created_at = now;
          out.created_by = actor?.userId ?? null;
          if (!out.id) out.id = newId();
        }
        return out as typeof row;
      },
      call: (op, input) => this.invokeWith(ctx, op, input),
      moduleSettings: (id) => this.moduleSettings(id, store),
    };
    return ctx;
  }

  private async invokeWith<O>(ctx: OpContext, name: string, input: unknown): Promise<O> {
    const op = this.ops.get(name);
    if (!op) throw new AppError("unknown_op", `Unknown operation ${name}`, 404);
    if (op.module && !this.isEnabled(op.module))
      throw new AppError("module_disabled", `Module ${op.module} is disabled`, 404);
    if (op.permission !== null) {
      if (!ctx.actor) throw new AppError("unauthenticated", "Login required", 401);
      if (op.permission) assertCan(ctx.actor, op.permission);
    }
    const parsed = op.input.safeParse(input ?? {});
    if (!parsed.success) throw new AppError("validation", "Invalid input", 400, z.treeifyError(parsed.error));
    return (await op.handler(ctx, parsed.data)) as O;
  }

  /** Main entry point for both HTTP routes and the in-browser LocalApiClient. */
  async invoke<O = unknown>(name: string, input: unknown, actor: Actor | null): Promise<O> {
    const op = this.ops.get(name);
    if (!op) throw new AppError("unknown_op", `Unknown operation ${name}`, 404);
    const mutates = op.mutates ?? op.method !== "GET";
    if (!mutates) return this.invokeWith<O>(this.context(this.store, actor), name, input);
    return this.store.transaction((tx) => this.invokeWith<O>(this.context(tx, actor), name, input));
  }

  async seed(actor: Actor = SYSTEM_ACTOR): Promise<void> {
    const refs = new Map<string, string>();
    for (const m of this.modules.values()) {
      if (!this.isEnabled(m.id) || !m.seed) continue;
      await m.seed({
        store: this.store,
        kernel: this,
        actor,
        refs,
        call: (op, input) => this.invoke(op, input, actor),
      });
    }
  }
}

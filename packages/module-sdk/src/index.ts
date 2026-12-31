/**
 * Module SDK. A module is split in two entry points:
 *   - "@fathom/module-<id>"     → ModuleManifest (migrations, permissions, ops, seed, dashboard hooks). No DOM/Node.
 *   - "@fathom/module-<id>/ui"  → ModuleUi (nav items, pages, widgets, requirement panels). React; web app only.
 */
export {
  defineEntityModule,
  defineOp,
  entityOps,
  entityInputSchema,
  overdueActions,
  type EntityDef,
  type FieldDef,
  type ModuleManifest,
  type NextAction,
  type OpContext,
  type ReviewInput,
  type SeedContext,
} from "@fathom/core";

export type ExperienceLevel = "simple" | "standard" | "expert";

export type NavArea =
  "home" | "tasks" | "requirements" | "documents" | "risks" | "controls" | "incidents" | "audits" | "admin";

export interface NavItem {
  to: string;
  label: string;
  /** Emoji or short icon name rendered by the shell. */
  icon?: string;
  /** The menu entry it belongs to; pages of one area are tabs of each other. */
  area: NavArea;
  minExperience?: ExperienceLevel;
}

export interface PageDef {
  /** Path pattern relative to app root, e.g. "/risks/matrix". Generic entity pages are generated automatically. */
  path: string;
  component: (props: { params: Record<string, string> }) => unknown;
}

export interface DashboardWidgetDef {
  id: string;
  title: string;
  component: () => unknown;
  minExperience?: ExperienceLevel;
}

export interface RequirementPanelDef {
  id: string;
  title: string;
  /** Panel shows only when the requirement's effective depth ≥ minDepth. */
  minDepth: 1 | 2 | 3;
  /** Optional filter: show the panel only on matching requirements (default: all). */
  appliesTo?: (req: { refId: string; frameworkUrn: string; tags: string[] }) => boolean;
  component: (props: { requirementId: string; depth: number }) => unknown;
}

export interface ModuleUi {
  moduleId: string;
  nav?: NavItem[];
  pages?: PageDef[];
  /** Pages that work without signing in and without the menu around them, such as where a link in a mail goes. */
  publicPages?: PageDef[];
  widgets?: DashboardWidgetDef[];
  requirementPanels?: RequirementPanelDef[];
  /** Entity types for which generic list/detail/form pages are generated. */
  entityPages?: string[];
  /** What a record says in a sentence or two, per entity type (above its fields, instead of its computed ones). */
  entitySummaries?: Record<string, (props: { row: Record<string, unknown> }) => unknown>;
  /** Custom detail-page extras per entity type (rendered under the generic form). */
  entityExtras?: Record<string, (props: { id: string; row: Record<string, unknown> }) => unknown>;
}

/** Topologically order modules so dependencies come first. Throws on cycles. */
export function resolveOrder<T extends { id: string; dependsOn?: { id: string; optional?: boolean }[] }>(
  mods: T[],
): T[] {
  const byId = new Map(mods.map((m) => [m.id, m]));
  const out: T[] = [];
  const state = new Map<string, "visiting" | "done">();
  const visit = (m: T, stack: string[]) => {
    const s = state.get(m.id);
    if (s === "done") return;
    if (s === "visiting") throw new Error(`Module dependency cycle: ${[...stack, m.id].join(" → ")}`);
    state.set(m.id, "visiting");
    for (const d of m.dependsOn ?? []) {
      const dep = byId.get(d.id);
      if (dep) visit(dep, [...stack, m.id]);
      else if (!d.optional) throw new Error(`Module ${m.id} depends on unknown module ${d.id}`);
    }
    state.set(m.id, "done");
    out.push(m);
  };
  for (const m of mods) visit(m, []);
  return out;
}

import { lazy, Suspense, useEffect, useMemo, type ComponentType, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  EntityDetailPage,
  EntityListPage,
  Link,
  Router,
  Routes,
  Spinner,
  atLeast,
  useApi,
  useEnabled,
  useLocation,
  useMe,
  useOp,
} from "@fathom/ui";
import { Shell } from "./Shell";
import { ENTITY_DEFS, MODULE_UIS } from "./modules";
import { Dashboard } from "./pages/Dashboard";
import { Login, Bootstrap } from "./pages/Login";

// Pages other than the dashboard load when first opened: the first screen downloads and parses less (the YAML
// reader goes with Frameworks, the QR code with Profile).
const SetupWizard = lazy(() => import("./pages/SetupWizard").then((x) => ({ default: x.SetupWizard })));
const Requirements = lazy(() => import("./pages/Requirements").then((x) => ({ default: x.Requirements })));
const RequirementDetail = lazy(() =>
  import("./pages/RequirementDetail").then((x) => ({ default: x.RequirementDetail })),
);
const Frameworks = lazy(() => import("./pages/Frameworks").then((x) => ({ default: x.Frameworks })));
const Soa = lazy(() => import("./pages/Soa").then((x) => ({ default: x.Soa })));
const Checklist = lazy(() => import("./pages/Checklist").then((x) => ({ default: x.Checklist })));
const Documents = lazy(() => import("./pages/Documents").then((x) => ({ default: x.Documents })));
const DocumentDetail = lazy(() => import("./pages/Documents").then((x) => ({ default: x.DocumentDetail })));
const Tasks = lazy(() => import("./pages/Tasks").then((x) => ({ default: x.Tasks })));
const TaskDetail = lazy(() => import("./pages/Tasks").then((x) => ({ default: x.TaskDetail })));
const Reports = lazy(() => import("./pages/Reports").then((x) => ({ default: x.Reports })));
const Profile = lazy(() => import("./pages/Profile").then((x) => ({ default: x.Profile })));
const ModulesAdmin = lazy(() => import("./pages/admin/Modules").then((x) => ({ default: x.ModulesAdmin })));
const UsersAdmin = lazy(() => import("./pages/admin/Users").then((x) => ({ default: x.UsersAdmin })));
const AuditLog = lazy(() => import("./pages/admin/AuditLog").then((x) => ({ default: x.AuditLog })));
const Organisation = lazy(() =>
  import("./pages/admin/Organisation").then((x) => ({ default: x.Organisation })),
);
const Connectors = lazy(() => import("./pages/admin/Connectors").then((x) => ({ default: x.Connectors })));
const DataAdmin = lazy(() => import("./pages/admin/Data").then((x) => ({ default: x.DataAdmin })));
const BrandingAdmin = lazy(() =>
  import("./pages/admin/Branding").then((x) => ({ default: x.BrandingAdmin })),
);
const MailAdmin = lazy(() => import("./pages/admin/Mail").then((x) => ({ default: x.MailAdmin })));

interface RouteDef {
  path: string;
  render: (params: Record<string, string>) => ReactNode;
  module?: string;
}

const specificity = (p: string) =>
  p.split("/").filter((s) => s && !s.startsWith(":")).length * 10 -
  p.split("/").filter((s) => s.startsWith(":")).length;

function useRoutes(): RouteDef[] {
  return useMemo(() => {
    const r: RouteDef[] = [
      { path: "/", render: () => <Dashboard /> },
      { path: "/setup", render: () => <SetupWizard /> },
      { path: "/requirements", render: () => <Requirements /> },
      { path: "/requirements/:id", render: (p) => <RequirementDetail id={p.id!} /> },
      { path: "/frameworks", render: () => <Frameworks /> },
      { path: "/soa", render: () => <Soa /> },
      { path: "/checklist", render: () => <Checklist /> },
      { path: "/documents", render: () => <Documents /> },
      { path: "/documents/:id", render: (p) => <DocumentDetail id={p.id!} /> },
      { path: "/tasks", render: () => <Tasks /> },
      { path: "/tasks/:id", render: (p) => <TaskDetail id={p.id!} /> },
      { path: "/reports", render: () => <Reports />, module: "reporting" },
      { path: "/profile", render: () => <Profile /> },
      { path: "/admin/modules", render: () => <ModulesAdmin /> },
      { path: "/admin/users", render: () => <UsersAdmin /> },
      { path: "/admin/audit", render: () => <AuditLog /> },
      { path: "/admin/organisation", render: () => <Organisation /> },
      { path: "/admin/connectors", render: () => <Connectors /> },
      { path: "/admin/data", render: () => <DataAdmin /> },
      { path: "/admin/branding", render: () => <BrandingAdmin /> },
      { path: "/admin/mail", render: () => <MailAdmin /> },
    ];
    for (const ui of MODULE_UIS) {
      for (const p of ui.pages ?? [])
        r.push({
          path: p.path,
          render: (params) => {
            const C = p.component as ComponentType<{ params: Record<string, string> }>;
            return <C params={params} />;
          },
          module: ui.moduleId,
        });
      for (const type of ui.entityPages ?? []) {
        const e = ENTITY_DEFS.get(type);
        if (!e) continue;
        const Summary = ui.entitySummaries?.[type] as
          ComponentType<{ id: string; row: Record<string, unknown> }> | undefined;
        const Extra = ui.entityExtras?.[type] as
          ComponentType<{ id: string; row: Record<string, unknown> }> | undefined;
        r.push({ path: e.def.route, render: () => <EntityListPage def={e.def} />, module: ui.moduleId });
        r.push({
          path: `${e.def.route}/:id`,
          render: (p) => (
            <EntityDetailPage
              def={e.def}
              id={p.id!}
              summary={Summary ? <ExtraLoader type={type} id={p.id!} Extra={Summary} /> : undefined}
              extra={Extra ? <ExtraLoader type={type} id={p.id!} Extra={Extra} /> : undefined}
            />
          ),
          module: ui.moduleId,
        });
      }
    }
    return r.sort((a, b) => specificity(b.path) - specificity(a.path));
  }, []);
}

function ExtraLoader({
  type,
  id,
  Extra,
}: {
  type: string;
  id: string;
  Extra: ComponentType<{ id: string; row: Record<string, unknown> }>;
}) {
  const row = useOp<Record<string, unknown>>(`${type}.get`, { id });
  return row.data ? <Extra id={id} row={row.data} /> : null;
}

function ModuleGate({ module, children }: { module?: string; children: ReactNode }) {
  const { t } = useTranslation();
  const enabled = useEnabled();
  const mods = useOp<unknown[]>("modules.list");
  if (!module) return <>{children}</>;
  if (!mods.data) return <Spinner />;
  if (!enabled(module))
    return (
      <div className="rounded-lg border border-dashed border-line p-8 text-center">
        <p className="font-medium">{t("modules.disabledTitle")}</p>
        <p className="mt-1 text-sm text-ink-muted">{t("modules.disabledText")}</p>
        <Link
          href="/admin/modules"
          className="mt-3 inline-block text-sm text-accent-700 hover:underline dark:text-accent-300"
        >
          {t("nav.modules")}
        </Link>
      </div>
    );
  return <>{children}</>;
}

function Authenticated() {
  const routes = useRoutes();
  const me = useMe();
  const org = useOp<{ settings: { setupComplete?: boolean; language?: string } }>("org.get");
  const { i18n } = useTranslation();
  const [loc, navigate] = useLocation();
  useEffect(() => {
    const lang = me.data?.locale ?? localStorage.getItem("fathom-lang");
    if (lang && i18n.language !== lang) void i18n.changeLanguage(lang);
  }, [me.data?.locale, i18n]);
  useEffect(() => {
    if (org.data && !org.data.settings.setupComplete && loc === "/" && me.data?.roles.includes("admin"))
      navigate("/setup");
  }, [org.data, loc, me.data, navigate]);
  return (
    <Shell>
      <Suspense fallback={<Spinner />}>
        <Routes
          routes={routes}
          render={(r, params) => (
            <ModuleGate key={r.path} module={r.module}>
              {r.render(params)}
            </ModuleGate>
          )}
          fallback={<NotFound />}
        />
      </Suspense>
    </Shell>
  );
}

function NotFound() {
  const { t } = useTranslation();
  return (
    <p className="text-sm text-ink-muted">
      {t("common.notFound")}{" "}
      <Link href="/" className="text-accent-700 underline">
        {t("nav.dashboard")}
      </Link>
    </p>
  );
}

function Gate() {
  const api = useApi();
  const org = useOp<{ hasUsers: boolean }>("org.get");
  const me = useMe();
  if (api.runtime === "server") {
    if (org.isLoading) return <Spinner />;
    if (org.data && !org.data.hasUsers) return <Bootstrap />;
    if (me.isLoading) return <Spinner />;
    if (me.error) return <Login />;
  } else if (me.isLoading) return <Spinner />;
  return <Authenticated />;
}

const PUBLIC_ROUTES: RouteDef[] = MODULE_UIS.flatMap((ui) =>
  (ui.publicPages ?? []).map((p) => ({
    path: p.path,
    render: (params) => {
      const C = p.component as ComponentType<{ params: Record<string, string> }>;
      return <C params={params} />;
    },
  })),
);

export function App() {
  const api = useApi();
  const content = (
    <Routes routes={PUBLIC_ROUTES} render={(r, params) => <>{r.render(params)}</>} fallback={<Gate />} />
  );
  return api.runtime === "local" ? (
    <Router hash>{content}</Router>
  ) : (
    <Router base={import.meta.env.BASE_URL.replace(/\/$/, "")}>{content}</Router>
  );
}

export { atLeast };

import { useTranslation } from "react-i18next";
import type { ModuleUi } from "@fathom/module-sdk";
import { Card, PageHeader, Progress, Spinner, cx, useOp, Link } from "@fathom/ui";

interface Cov {
  framework: { id: string; name: string };
  total: number;
  direct: number;
  covered: number;
  mapped: number;
  nodes: {
    id: string;
    refId: string;
    title: string;
    direct: boolean;
    viaMapping: boolean;
    sources: { refId: string }[];
  }[];
}

export function CoveragePage() {
  const { t } = useTranslation();
  const cov = useOp<Cov[]>("mapping.coverage", {});
  if (!cov.data) return <Spinner />;
  const look = (n: Cov["nodes"][number]) =>
    n.direct ? "direct" : n.viaMapping ? "via" : n.sources.length ? "mappedOpen" : "unmapped";
  return (
    <div>
      <PageHeader title={t("mapping.title")} subtitle={t("mapping.subtitle")} />
      <ul
        className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-muted"
        aria-label={t("mapping.legend")}
      >
        {(["direct", "via", "mappedOpen", "unmapped"] as const).map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span aria-hidden className={cx("size-3 rounded", COLOURS[k])} />
            {t(`mapping.${k}`)}
          </li>
        ))}
      </ul>
      <div className="space-y-4">
        {cov.data.map((c, at) => (
          <Card key={c.framework.id}>
            <details open={at === 0}>
              <summary className="cursor-pointer">
                <span className="text-sm font-semibold">{c.framework.name}</span>
                <span className="ml-2 text-xs text-ink-muted">
                  {t("mapping.summary", { covered: c.covered, total: c.total, direct: c.direct })}
                </span>
                <Progress value={c.covered} total={c.total} className="mt-2" />
              </summary>
              <ul className="mt-3 grid gap-x-4 gap-y-0.5 sm:grid-cols-2 lg:grid-cols-3">
                {c.nodes.map((n) => (
                  <li key={n.id}>
                    <Link
                      href={`/requirements/${n.id}`}
                      title={`${n.refId} ${n.title}: ${t(`mapping.${look(n)}`)}${n.sources.length ? ` ← ${n.sources.map((s) => s.refId).join(", ")}` : ""}`}
                      className="flex items-center gap-2 rounded px-1 py-1 text-xs hover:bg-subtle"
                    >
                      <span
                        role="img"
                        aria-label={t(`mapping.${look(n)}`)}
                        className={cx("size-3 shrink-0 rounded", COLOURS[look(n)])}
                      />
                      <span className="w-12 shrink-0 font-mono text-ink-muted">{n.refId}</span>
                      <span className="truncate">{n.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          </Card>
        ))}
      </div>
    </div>
  );
}

const COLOURS = {
  direct: "bg-emerald-600",
  via: "bg-emerald-300",
  mappedOpen: "bg-amber-300",
  unmapped: "border border-line bg-subtle",
};

export const frameworkMappingUi: ModuleUi = {
  moduleId: "framework-mapping",
  nav: [{ to: "/mapping", label: "nav.mapping", icon: "⋈", area: "requirements", minExperience: "standard" }],
  pages: [{ path: "/mapping", component: () => <CoveragePage /> }],
};
export default frameworkMappingUi;

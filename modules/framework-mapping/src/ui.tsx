import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import type { ModuleUi } from "@fathom/module-sdk";
import { Card, PageHeader, Progress, Spinner, cx, useOp } from "@fathom/ui";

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
  return (
    <div>
      <PageHeader title={t("mapping.title")} subtitle={t("mapping.subtitle")} />
      <div className="space-y-4">
        {cov.data.map((c) => (
          <Card
            key={c.framework.id}
            title={c.framework.name}
            actions={
              <span className="text-xs text-ink-muted">
                {t("mapping.summary", { covered: c.covered, total: c.total, direct: c.direct })}
              </span>
            }
          >
            <Progress value={c.covered} total={c.total} className="mb-3" />
            <div className="flex flex-wrap gap-1" role="list">
              {c.nodes.map((n) => (
                <Link
                  key={n.id}
                  role="listitem"
                  href={`/requirements/${n.id}`}
                  title={`${n.refId} ${n.title}${n.sources.length ? ` ← ${n.sources.map((s) => s.refId).join(", ")}` : ""}`}
                  className={cx(
                    "flex h-8 min-w-12 items-center justify-center rounded px-1 text-[10px] font-medium tabular-nums",
                    n.direct
                      ? "bg-emerald-600 text-white"
                      : n.viaMapping
                        ? "bg-emerald-300 text-emerald-950"
                        : n.sources.length
                          ? "bg-amber-200 text-amber-950"
                          : "bg-subtle text-ink-muted",
                  )}
                >
                  {n.refId}
                </Link>
              ))}
            </div>
          </Card>
        ))}
        <div className="flex flex-wrap gap-4 text-xs text-ink-muted">
          <span>
            <span className="mr-1 inline-block size-3 rounded bg-emerald-600 align-middle" />
            {t("mapping.direct")}
          </span>
          <span>
            <span className="mr-1 inline-block size-3 rounded bg-emerald-300 align-middle" />
            {t("mapping.via")}
          </span>
          <span>
            <span className="mr-1 inline-block size-3 rounded bg-amber-200 align-middle" />
            {t("mapping.mappedOpen")}
          </span>
          <span>
            <span className="mr-1 inline-block size-3 rounded bg-subtle align-middle" />
            {t("mapping.unmapped")}
          </span>
        </div>
      </div>
    </div>
  );
}

export const frameworkMappingUi: ModuleUi = {
  moduleId: "framework-mapping",
  nav: [{ to: "/mapping", label: "nav.mapping", icon: "⋈", group: "assurance", minExperience: "standard" }],
  pages: [{ path: "/mapping", component: () => <CoveragePage /> }],
};
export default frameworkMappingUi;

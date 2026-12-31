import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Card, PageHeader, Progress, Spinner, Stat, atLeast, useMe, useOp, Link } from "@fathom/ui";

interface Dash {
  actions: { id: string; title: string; detail?: string; priority: number; href: string; module: string }[];
  metrics: {
    key: string;
    label: string;
    value: number;
    tone?: "ok" | "warn" | "bad";
    href?: string;
    module: string;
  }[];
  progress: {
    framework: { id: string; name: string };
    themes: { id: string; refId: string; title: string; implemented: number; total: number }[];
  }[];
  checklist: { total: number; satisfied: number };
  depthCounts: number[];
}

export function Dashboard() {
  const { t } = useTranslation();
  const me = useMe().data;
  const d = useOp<Dash>("dashboard.get");
  const [all, setAll] = useState(false);
  if (!d.data) return <Spinner />;
  const actions = all ? d.data.actions : d.data.actions.slice(0, 5);
  // Only what is off: how many assets or risks there are is on their own pages.
  const problems = d.data.metrics.filter((m) => m.value && (m.tone === "warn" || m.tone === "bad"));
  return (
    <div>
      <PageHeader
        title={t("dashboard.greeting", { name: me?.displayName?.split(" ")[0] ?? "" })}
        subtitle={t("dashboard.subtitle")}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card
          title={t("dashboard.next")}
          className="lg:col-span-2"
          actions={
            d.data.actions.length > 5 && (
              <button
                className="text-xs text-accent-700 hover:underline dark:text-accent-300"
                onClick={() => setAll(!all)}
              >
                {all ? t("common.showLess") : t("common.showAll", { count: d.data.actions.length })}
              </button>
            )
          }
        >
          {actions.length === 0 ? (
            <p className="text-sm text-ink-muted">{t("dashboard.allDone")}</p>
          ) : (
            <ol className="divide-y divide-line" data-testid="next-actions">
              {actions.map((a, i) => (
                <li key={a.id}>
                  <Link href={a.href} className="flex items-start gap-3 py-2.5 hover:bg-subtle">
                    <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-50 text-xs font-semibold text-accent-800 dark:bg-accent-800/30 dark:text-accent-100">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-ink">{a.title}</span>
                      {a.detail && <span className="block text-xs text-ink-muted">{a.detail}</span>}
                    </span>
                    {a.priority >= 90 ? (
                      <Badge tone="red">{t("dashboard.urgent")}</Badge>
                    ) : a.priority >= 70 ? (
                      <Badge tone="amber">{t("dashboard.soon")}</Badge>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <div className="space-y-4">
          <Card
            title={t("dashboard.checklist")}
            actions={
              <Link
                href="/checklist"
                className="text-xs text-accent-700 hover:underline dark:text-accent-300"
              >
                {t("common.open")}
              </Link>
            }
          >
            <div className="mb-2 text-sm text-ink-muted">
              {t("dashboard.checklistText", {
                satisfied: d.data.checklist.satisfied,
                total: d.data.checklist.total,
              })}
            </div>
            <Progress value={d.data.checklist.satisfied} total={d.data.checklist.total} />
          </Card>
          {atLeast(me?.experienceMode, "expert") && (
            <Card title={t("dashboard.depthMix")}>
              <div className="grid grid-cols-4 gap-2 text-center text-xs">
                {d.data.depthCounts.map((c, i) => (
                  <div key={i}>
                    <div className="text-lg font-semibold tabular-nums">{c}</div>
                    <div className="text-ink-muted">{t(`depth.${i}`)}</div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
      {problems.length > 0 && (
        <section className="mt-4" aria-label={t("dashboard.outside")}>
          <h2 className="mb-2 text-sm font-semibold">{t("dashboard.outside")}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="metrics">
            {problems.map((m) => (
              <Stat
                key={m.key}
                label={t(`metric.${m.key}`, { defaultValue: m.label })}
                value={m.value}
                tone={m.tone}
                href={m.href}
                why={t(`metricWhy.${m.key}`, { defaultValue: "" })}
              />
            ))}
          </div>
        </section>
      )}
      <Card title={t("dashboard.progress")} className="mt-4">
        <ul className="divide-y divide-line">
          {d.data.progress
            .filter((p) => p.themes.length)
            .map((p) => {
              const sum = (k: "implemented" | "total") => p.themes.reduce((n, th) => n + th[k], 0);
              return (
                <li key={p.framework.id}>
                  <details>
                    <summary className="flex cursor-pointer items-center gap-3 py-2 text-sm">
                      <span className="min-w-0 flex-1 truncate font-medium">{p.framework.name}</span>
                      <span className="text-xs tabular-nums text-ink-muted">
                        {sum("implemented")}/{sum("total")}
                      </span>
                      <Progress value={sum("implemented")} total={sum("total")} className="w-32 sm:w-56" />
                    </summary>
                    <ul className="space-y-1.5 pb-3 pl-4">
                      {p.themes.map((th) => (
                        <li key={th.id} className="flex items-center gap-3 text-xs">
                          <span className="min-w-0 flex-1 truncate">{th.title}</span>
                          <span className="tabular-nums text-ink-muted">
                            {th.implemented}/{th.total}
                          </span>
                          <Progress value={th.implemented} total={th.total} className="w-32 sm:w-56" />
                        </li>
                      ))}
                      <li>
                        <Link
                          href={`/requirements?fw=${p.framework.id}`}
                          className="text-xs text-accent-700 hover:underline dark:text-accent-300"
                        >
                          {t("common.open")}
                        </Link>
                      </li>
                    </ul>
                  </details>
                </li>
              );
            })}
        </ul>
      </Card>
    </div>
  );
}

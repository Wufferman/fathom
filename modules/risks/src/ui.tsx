import { useState } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import type { ModuleUi } from "@fathom/module-sdk";
import { Button, Card, LinksPanel, PageHeader, Spinner, Tabs, cx, useOp } from "@fathom/ui";

interface Matrix {
  settings: { matrixSize: number; appetite: number; likelihoodLabels: string[]; impactLabels: string[] };
  cells: Record<string, { id: string; title: string }[]>;
  total: number;
}

export function RiskMatrix() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"inherent" | "residual">("inherent");
  const m = useOp<Matrix>("risks.matrix", { residual: mode === "residual" });
  const [sel, setSel] = useState<string | null>(null);
  if (!m.data) return <Spinner />;
  const n = m.data.settings.matrixSize;
  const rows = Array.from({ length: n }, (_, i) => n - i);
  const cols = Array.from({ length: n }, (_, i) => i + 1);
  const tone = (s: number) =>
    s > m.data!.settings.appetite * 1.8
      ? "bg-red-500/80 text-white"
      : s > m.data!.settings.appetite
        ? "bg-orange-400/80 text-white"
        : s > m.data!.settings.appetite / 2
          ? "bg-amber-200 text-amber-950 dark:bg-amber-700 dark:text-white"
          : "bg-emerald-200 text-emerald-950 dark:bg-emerald-800 dark:text-white";
  const selected = sel ? (m.data.cells[sel] ?? []) : [];
  return (
    <div>
      <PageHeader
        title={t("risks.matrix")}
        subtitle={t("risks.appetite", { value: m.data.settings.appetite })}
        actions={
          <Link href="/risks">
            <Button>{t("risks.register")}</Button>
          </Link>
        }
      />
      <Tabs
        value={mode}
        onChange={setMode}
        items={[
          { value: "inherent", label: t("risks.inherent") },
          { value: "residual", label: t("risks.residual") },
        ]}
      />
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex">
            <div className="flex w-6 items-center justify-center">
              <span className="-rotate-90 whitespace-nowrap text-xs text-ink-muted">
                {t("field.risk.likelihood")}
              </span>
            </div>
            <div className="flex-1">
              <div
                className="grid gap-1"
                style={{ gridTemplateColumns: `7rem repeat(${n}, minmax(0, 1fr))` }}
              >
                {rows.map((l) => [
                  <div
                    key={`l${l}`}
                    className="flex items-center justify-end pr-2 text-right text-xs text-ink-muted"
                  >
                    {m.data!.settings.likelihoodLabels[l - 1] ?? l}
                  </div>,
                  ...cols.map((i) => {
                    const key = `${l}:${i}`;
                    const items = m.data!.cells[key] ?? [];
                    return (
                      <button
                        key={key}
                        aria-label={`${t("field.risk.likelihood")} ${l}, ${t("field.risk.impact")} ${i}: ${items.length}`}
                        onClick={() => setSel(key)}
                        className={cx(
                          "flex aspect-[4/3] items-center justify-center rounded text-lg font-semibold tabular-nums",
                          tone(l * i),
                          sel === key && "ring-2 ring-ink ring-offset-2",
                        )}
                      >
                        {items.length || ""}
                      </button>
                    );
                  }),
                ])}
                <div />
                {cols.map((i) => (
                  <div key={i} className="pt-1 text-center text-xs text-ink-muted">
                    {m.data!.settings.impactLabels[i - 1] ?? i}
                  </div>
                ))}
              </div>
              <div className="mt-1 text-center text-xs text-ink-muted">{t("field.risk.impact")}</div>
            </div>
          </div>
        </Card>
        <Card title={sel ? t("risks.cell", { cell: sel.replace(":", " × ") }) : t("risks.pickCell")}>
          <ul className="space-y-1 text-sm">
            {selected.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/risks/${r.id}`}
                  className="text-accent-700 hover:underline dark:text-accent-300"
                >
                  {r.title}
                </Link>
              </li>
            ))}
            {sel && !selected.length && <li className="text-ink-faint">{t("common.noResults")}</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}

export const risksUi: ModuleUi = {
  moduleId: "risks",
  nav: [
    { to: "/risks", label: "nav.risks", icon: "⚠", group: "work" },
    { to: "/risks/matrix", label: "nav.riskMatrix", icon: "▦", group: "work", minExperience: "standard" },
  ],
  pages: [{ path: "/risks/matrix", component: () => <RiskMatrix /> }],
  entityPages: ["risk"],
  entityExtras: {
    risk: ({ id }) => (
      <Card>
        <LinksPanel
          type="risk"
          id={id}
          allow={["requirement", "control", "asset"]}
          title="Controls & requirements"
          writePerm="risks.write"
        />
      </Card>
    ),
  },
  requirementPanels: [
    {
      id: "risks",
      title: "risks.panel",
      minDepth: 2,
      component: ({ requirementId }) => (
        <LinksPanel type="requirement" id={requirementId} allow={["risk"]} title="Risks" relation="treats" />
      ),
    },
  ],
};
export default risksUi;

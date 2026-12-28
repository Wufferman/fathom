import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import type { ModuleUi } from "@fathom/module-sdk";
import { Card, LinksPanel, StatusBadge, formatDate, useOp } from "@fathom/ui";

function TestsForControl({ controlId }: { controlId: string }) {
  const { t, i18n } = useTranslation();
  const tests = useOp<any[]>("control_test.list", {});
  const rows = (tests.data ?? []).filter((x) => x.control_id === controlId);
  return (
    <Card
      title={t("controls.tests")}
      actions={
        <Link href="/controls/tests" className="text-xs text-accent-700 hover:underline dark:text-accent-300">
          {t("controls.allTests")}
        </Link>
      }
    >
      {rows.length === 0 ? (
        <p className="text-sm text-ink-faint">{t("controls.noTests")}</p>
      ) : (
        <ul className="divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-2 py-1.5">
              <StatusBadge status={r.result} />
              <Link href={`/controls/tests/${r.id}`} className="flex-1 truncate hover:underline">
                {r.title}
              </Link>
              <span className="text-xs text-ink-faint">{formatDate(r.tested_at, i18n.language)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function RequirementTests({ requirementId }: { requirementId: string }) {
  const { t, i18n } = useTranslation();
  const links = useOp<any[]>("links.list", { type: "requirement", id: requirementId });
  const tests = useOp<any[]>("control_test.list", {});
  const controlIds = new Set((links.data ?? []).filter((l) => l.type === "control").map((l) => l.id));
  const rows = (tests.data ?? []).filter((x) => controlIds.has(x.control_id));
  if (!controlIds.size) return <p className="text-sm text-ink-faint">{t("controls.linkFirst")}</p>;
  return rows.length === 0 ? (
    <p className="text-sm text-ink-faint">{t("controls.noTests")}</p>
  ) : (
    <ul className="divide-y divide-line text-sm">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center gap-2 py-1.5">
          <StatusBadge status={r.result} />
          <Link href={`/controls/tests/${r.id}`} className="flex-1 truncate hover:underline">
            {r.title}
          </Link>
          <span className="text-xs text-ink-faint">{formatDate(r.tested_at, i18n.language)}</span>
        </li>
      ))}
    </ul>
  );
}

export const controlsUi: ModuleUi = {
  moduleId: "controls",
  nav: [
    { to: "/controls", label: "nav.controls", icon: "⛨", group: "work" },
    {
      to: "/controls/tests",
      label: "nav.controlTests",
      icon: "✓",
      group: "assurance",
      minExperience: "standard",
    },
  ],
  entityPages: ["control_test", "control"],
  entityExtras: { control: ({ id }) => <TestsForControl controlId={id} /> },
  requirementPanels: [
    {
      id: "controls",
      title: "controls.panel",
      minDepth: 2,
      component: ({ requirementId }) => (
        <LinksPanel
          type="requirement"
          id={requirementId}
          allow={["control"]}
          title="Implementing controls"
          relation="implemented_by"
        />
      ),
    },
    {
      id: "control-tests",
      title: "controls.testsPanel",
      minDepth: 3,
      component: ({ requirementId }) => <RequirementTests requirementId={requirementId} />,
    },
  ],
};
export default controlsUi;

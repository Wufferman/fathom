import { Link } from "wouter";
import type { ModuleUi } from "@fathom/module-sdk";
import { Card, StatusBadge, useOp } from "@fathom/ui";

function Findings({ id }: { id: string }) {
  const rows = (useOp<any[]>("finding.list", {}).data ?? []).filter((r) => r.audit_id === id);
  return (
    <Card
      title="Findings"
      actions={
        <Link href="/audits/findings" className="text-xs hover:underline">
          All findings
        </Link>
      }
    >
      {rows.length ? (
        <ul className="text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-2 py-1">
              <StatusBadge status={r.finding_type} />
              <Link href={`/audits/findings/${r.id}`} className="flex-1 hover:underline">
                {r.title}
              </Link>
              <StatusBadge status={r.status} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-faint">—</p>
      )}
    </Card>
  );
}

export const auditsUi: ModuleUi = {
  moduleId: "audits",
  nav: [
    { to: "/audits", label: "nav.audits", icon: "⌕", group: "assurance" },
    {
      to: "/audits/findings",
      label: "nav.findings",
      icon: "!",
      group: "assurance",
      minExperience: "standard",
    },
  ],
  entityPages: ["finding", "audit"],
  entityExtras: { audit: ({ id }) => <Findings id={id} /> },
};
export default auditsUi;

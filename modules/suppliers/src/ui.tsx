import { Link } from "wouter";
import type { ModuleUi } from "@fathom/module-sdk";
import { Card, StatusBadge, formatDate, useOp } from "@fathom/ui";

function Assessments({ id }: { id: string }) {
  const rows = (useOp<any[]>("supplier_assessment.list", {}).data ?? []).filter((r) => r.supplier_id === id);
  return (
    <Card
      title="Assessments"
      actions={
        <Link href="/suppliers/assessments" className="text-xs hover:underline">
          All
        </Link>
      }
    >
      {rows.length ? (
        <ul className="text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex gap-2 py-1">
              <StatusBadge status={r.result} />
              <Link href={`/suppliers/assessments/${r.id}`} className="hover:underline">
                {r.title}
              </Link>
              <span className="text-ink-faint">{formatDate(r.assessed_at)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-faint">—</p>
      )}
    </Card>
  );
}

export const suppliersUi: ModuleUi = {
  moduleId: "suppliers",
  nav: [{ to: "/suppliers", label: "nav.suppliers", icon: "⇄", group: "work" }],
  entityPages: ["supplier_assessment", "supplier"],
  entityExtras: { supplier: ({ id }) => <Assessments id={id} /> },
};
export default suppliersUi;

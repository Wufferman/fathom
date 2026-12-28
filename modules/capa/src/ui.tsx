import { Link } from "wouter";
import type { ModuleUi } from "@fathom/module-sdk";
import { Card, StatusBadge, useOp } from "@fathom/ui";

function Actions({ id }: { id: string }) {
  const rows = (useOp<any[]>("corrective_action.list", {}).data ?? []).filter(
    (r) => r.nonconformity_id === id,
  );
  return (
    <Card
      title="Corrective actions"
      actions={
        <Link href="/capa/actions" className="text-xs hover:underline">
          All actions
        </Link>
      }
    >
      {rows.length ? (
        <ul className="text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-2 py-1">
              <StatusBadge status={r.status} />
              <Link href={`/capa/actions/${r.id}`} className="flex-1 hover:underline">
                {r.action}
              </Link>
              {r.effective ? "✓ effective" : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-faint">—</p>
      )}
    </Card>
  );
}

export const capaUi: ModuleUi = {
  moduleId: "capa",
  nav: [{ to: "/capa", label: "nav.capa", icon: "↻", group: "assurance" }],
  entityPages: ["corrective_action", "nonconformity"],
  entityExtras: { nonconformity: ({ id }) => <Actions id={id} /> },
};
export default capaUi;

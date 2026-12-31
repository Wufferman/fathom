import { useTranslation } from "react-i18next";
import type { ModuleUi } from "@fathom/module-sdk";
import {
  Button,
  Card,
  ErrorBox,
  LinksPanel,
  UserName,
  formatDate,
  useCan,
  useMe,
  useMutateOp,
  useOp,
} from "@fathom/ui";

function PolicyActions({ id, row }: { id: string; row: Record<string, unknown> }) {
  const { t, i18n } = useTranslation();
  const can = useCan();
  const me = useMe().data;
  const approve = useMutateOp("policies.approve");
  const ack = useMutateOp("policies.acknowledge");
  const acks = useOp<any[]>("policy_ack.list", {});
  const mine = (acks.data ?? []).filter((a) => a.policy_id === id);
  const acked = mine.some((a) => a.user_id === me?.id && a.version_label === row.version_label);
  return (
    <Card title={t("policies.lifecycle")}>
      <div className="flex flex-wrap gap-2">
        {row.status !== "approved" && can("policies.approve") && (
          <Button variant="primary" onClick={() => approve.mutate({ id })}>
            {t("policies.approve")}
          </Button>
        )}
        {row.status === "approved" && !acked && (
          <Button variant="primary" onClick={() => ack.mutate({ id })}>
            {t("policies.acknowledge")}
          </Button>
        )}
        {acked && (
          <span className="text-sm text-emerald-700 dark:text-emerald-300">
            ✓ {t("policies.acknowledged")}
          </span>
        )}
      </div>
      <ErrorBox error={approve.error ?? ack.error} />
      {row.approved_at ? (
        <p className="mt-2 text-xs text-ink-muted">
          {t("policies.approvedBy")} <UserName id={row.approved_by as string} /> ·{" "}
          {formatDate(row.approved_at, i18n.language)}
        </p>
      ) : null}
      {row.requires_acknowledgement ? (
        <div className="mt-3">
          <h4 className="text-xs font-semibold text-ink-muted">
            {t("policies.acks", { count: mine.length })}
          </h4>
          <ul className="mt-1 text-sm">
            {mine.map((a) => (
              <li key={a.id}>
                <UserName id={a.user_id} /> · v{a.version_label} ·{" "}
                {formatDate(a.acknowledged_at, i18n.language)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {typeof row.body === "string" && row.body ? (
        <pre className="mt-4 max-h-96 overflow-auto whitespace-pre-wrap rounded bg-subtle p-3 font-sans text-sm">
          {row.body}
        </pre>
      ) : null}
    </Card>
  );
}

export const policiesUi: ModuleUi = {
  moduleId: "policies",
  nav: [{ to: "/policies", label: "nav.policies", icon: "§", area: "documents" }],
  entityPages: ["policy"],
  entityExtras: { policy: ({ id, row }) => <PolicyActions id={id} row={row} /> },
  requirementPanels: [
    {
      id: "policies",
      title: "policies.panel",
      minDepth: 2,
      component: ({ requirementId }) => (
        <LinksPanel
          type="requirement"
          id={requirementId}
          allow={["policy"]}
          title="Policies"
          relation="implemented_by"
        />
      ),
    },
  ],
};
export default policiesUi;

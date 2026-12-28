import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, Card, PageHeader, Spinner, Table, useMutateOp, useOp } from "@fathom/ui";
import type { AuditVerification } from "@fathom/core";

interface Entry {
  id: string;
  seq: number;
  at: string;
  actorName: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  diff: unknown;
  hash: string;
}
const PAGE = 50;

export function AuditLog() {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(0);
  const [type, setType] = useState("");
  const rows = useOp<Entry[]>("auditLog.list", {
    limit: PAGE,
    offset: page * PAGE,
    ...(type ? { entityType: type } : {}),
  });
  const [verify, setVerify] = useState<AuditVerification | null>(null);
  const run = useMutateOp<AuditVerification>("auditLog.verify", { invalidate: false, onSuccess: setVerify });
  return (
    <div>
      <PageHeader
        title={t("nav.audit")}
        subtitle={t("audit.subtitle")}
        actions={
          <Button onClick={() => run.mutate({})} disabled={run.isPending}>
            {t("audit.verify")}
          </Button>
        }
      />
      {verify && (
        <div
          role="status"
          className={`mb-3 rounded-md p-3 text-sm ${verify.ok ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-200" : "bg-red-50 text-red-900 dark:bg-red-900/20 dark:text-red-200"}`}
        >
          {verify.ok
            ? t("audit.ok", { count: verify.entries })
            : t("audit.broken", { seq: verify.firstBrokenSeq, reason: verify.reason })}
        </div>
      )}
      <div className="mb-3">
        <input
          aria-label={t("audit.entityType")}
          placeholder={t("audit.entityType")}
          className="rounded-md border border-line bg-surface px-2 py-1 text-sm"
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setPage(0);
          }}
        />
      </div>
      {!rows.data ? (
        <Spinner />
      ) : (
        <Card padded={false}>
          <Table
            head={[
              "#",
              t("audit.at"),
              t("audit.actor"),
              t("audit.action"),
              t("audit.entity"),
              t("audit.changes"),
            ]}
          >
            {rows.data.map((r) => (
              <tr key={r.id} className="align-top">
                <td className="px-3 py-1.5 font-mono text-xs text-ink-muted" title={r.hash}>
                  {r.seq}
                </td>
                <td className="whitespace-nowrap px-3 py-1.5 text-xs">
                  {new Date(r.at).toLocaleString(i18n.language)}
                </td>
                <td className="px-3 py-1.5 text-sm">{r.actorName}</td>
                <td className="px-3 py-1.5">
                  <Badge>{r.action}</Badge>
                </td>
                <td className="px-3 py-1.5 text-xs">
                  {r.entity_type}
                  {r.entity_id && (
                    <span className="ml-1 font-mono text-ink-faint">{r.entity_id.slice(-8)}</span>
                  )}
                </td>
                <td
                  className="max-w-md truncate px-3 py-1.5 font-mono text-[11px] text-ink-muted"
                  title={JSON.stringify(r.diff)}
                >
                  {r.diff ? JSON.stringify(r.diff) : ""}
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      <div className="mt-3 flex justify-between">
        <Button size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
          {t("common.previous")}
        </Button>
        <Button size="sm" disabled={(rows.data?.length ?? 0) < PAGE} onClick={() => setPage(page + 1)}>
          {t("common.next")}
        </Button>
      </div>
    </div>
  );
}

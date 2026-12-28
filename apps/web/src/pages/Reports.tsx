import { Fragment, useState } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import {
  Button,
  Card,
  PageHeader,
  Progress,
  Spinner,
  Table,
  Tabs,
  UserName,
  formatDate,
  useEnabled,
  useOp,
} from "@fathom/ui";
import { downloadBlob } from "./DemoBanner";

interface ReviewInput {
  key: string;
  title: string;
  items: { label: string; value: string | number; href?: string }[];
}
interface Dash {
  progress: {
    framework: { id: string; name: string };
    themes: { id: string; refId: string; title: string; implemented: number; total: number }[];
  }[];
  checklist: { total: number; satisfied: number };
}
type Row = Record<string, unknown> & { id: string };

async function riskXlsx(rows: Row[]) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Risk register");
  const cols = [
    "title",
    "treatment",
    "status",
    "likelihood",
    "impact",
    "inherent_score",
    "residual_score",
    "next_review_at",
  ];
  ws.addRow(cols.map((c) => c.replace(/_/g, " "))).font = { bold: true };
  for (const r of rows) ws.addRow(cols.map((c) => r[c] ?? ""));
  ws.columns.forEach((c, i) => (c.width = i === 0 ? 45 : 14));
  return new Blob([await wb.xlsx.writeBuffer()], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function Reports() {
  const { t, i18n } = useTranslation();
  const enabled = useEnabled();
  const [tab, setTab] = useState<"status" | "risks" | "review">("status");
  const org = useOp<{ name: string }>("org.get");
  const dash = useOp<Dash>("dashboard.get");
  const inputs = useOp<ReviewInput[]>("managementReview.inputs", {}, { enabled: tab === "review" });
  const risks = useOp<Row[]>("risk.list", {}, { enabled: tab === "risks" && enabled("risks") });
  const items = [
    { value: "status" as const, label: t("reports.status") },
    ...(enabled("risks") ? [{ value: "risks" as const, label: t("reports.risks") }] : []),
    { value: "review" as const, label: t("reports.review") },
  ];
  return (
    <div>
      <PageHeader
        title={t("nav.reports")}
        subtitle={t("reports.subtitle")}
        actions={
          <Button className="print:hidden" onClick={() => window.print()}>
            {t("common.print")}
          </Button>
        }
      />
      <div className="mb-4 print:hidden">
        <Tabs value={tab} onChange={setTab} items={items} />
      </div>
      <div className="mb-3 hidden print:block">
        <h2 className="text-lg font-semibold">
          {org.data?.name} — {items.find((i) => i.value === tab)?.label}
        </h2>
        <p className="text-xs">{formatDate(new Date().toISOString(), i18n.language)}</p>
      </div>
      {tab === "status" &&
        (!dash.data ? (
          <Spinner />
        ) : (
          <div className="space-y-4">
            {dash.data.progress.map((p) => (
              <Card key={p.framework.id} title={p.framework.name}>
                <ul className="space-y-2">
                  {p.themes.map((th) => (
                    <li key={th.id} className="grid grid-cols-[1fr_12rem_4rem] items-center gap-3 text-sm">
                      <Link href={`/requirements/${th.id}`} className="hover:underline">
                        <span className="mr-2 font-mono text-xs text-ink-muted">{th.refId}</span>
                        {th.title}
                      </Link>
                      <Progress value={th.implemented} total={th.total} />
                      <span className="text-right text-xs tabular-nums">
                        {th.implemented}/{th.total}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
            <Card title={t("nav.checklist")}>
              <Progress value={dash.data.checklist.satisfied} total={dash.data.checklist.total} />
              <p className="mt-1 text-xs">
                {dash.data.checklist.satisfied}/{dash.data.checklist.total}
              </p>
            </Card>
          </div>
        ))}
      {tab === "risks" &&
        (!risks.data ? (
          <Spinner />
        ) : (
          <Card
            padded={false}
            actions={
              <Button
                size="sm"
                className="print:hidden"
                onClick={async () => downloadBlob(await riskXlsx(risks.data!), "risk-register.xlsx")}
              >
                XLSX
              </Button>
            }
            title={t("reports.risks")}
          >
            <Table
              head={[
                t("field.title"),
                t("field.treatment"),
                t("field.status"),
                t("field.inherent_score"),
                t("field.residual_score"),
                t("field.owner_id"),
              ]}
            >
              {[...risks.data]
                .sort((a, b) => Number(b.inherent_score) - Number(a.inherent_score))
                .map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 text-sm">
                      <Link href={`/risks/${r.id}`} className="hover:underline">
                        {String(r.title)}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-sm">
                      {t(`enum.${r.treatment}`, { defaultValue: String(r.treatment) })}
                    </td>
                    <td className="px-3 py-2 text-sm">
                      {t(`status.${r.status}`, { defaultValue: String(r.status) })}
                    </td>
                    <td className="px-3 py-2 text-sm tabular-nums">{String(r.inherent_score ?? "")}</td>
                    <td className="px-3 py-2 text-sm tabular-nums">{String(r.residual_score ?? "")}</td>
                    <td className="px-3 py-2 text-sm">
                      <UserName id={r.owner_id as string | null} />
                    </td>
                  </tr>
                ))}
            </Table>
          </Card>
        ))}
      {tab === "review" &&
        (!inputs.data ? (
          <Spinner />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {inputs.data.map((i) => (
              <Card key={i.key} title={i.title}>
                <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
                  {i.items.map((it) => (
                    <Fragment key={it.label}>
                      <dt className="text-ink-muted">
                        {it.href ? (
                          <Link href={it.href} className="hover:underline">
                            {it.label}
                          </Link>
                        ) : (
                          it.label
                        )}
                      </dt>
                      <dd className="text-right tabular-nums">{it.value}</dd>
                    </Fragment>
                  ))}
                </dl>
              </Card>
            ))}
          </div>
        ))}
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Card,
  DepthBadge,
  PageHeader,
  Select,
  Spinner,
  Stat,
  StatusBadge,
  Table,
  useBranding,
  usePaged,
  useOp,
} from "@fathom/ui";
import { soaToCsv, type SoARow } from "@fathom/core";
import { useFrameworks } from "./Requirements";
import { downloadBlob } from "./DemoBanner";

interface Soa {
  framework: { name: string; copyright: string | null };
  generatedAt: string;
  rows: SoARow[];
  summary: {
    total: number;
    applicable: number;
    excluded: number;
    implemented: number;
    missingJustification: number;
  };
}

async function toXlsx(soa: Soa, orgName: string, product: string): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = product;
  const ws = wb.addWorksheet("Statement of Applicability");
  ws.addRow([`${orgName} — Statement of Applicability — ${soa.framework.name}`]).font = {
    bold: true,
    size: 14,
  };
  ws.addRow([`Generated ${soa.generatedAt.slice(0, 10)}`]);
  if (soa.framework.copyright) ws.addRow([soa.framework.copyright]).font = { italic: true, size: 8 };
  ws.addRow([]);
  const head = ws.addRow([
    "Ref",
    "Title",
    "Theme",
    "Applicable",
    "Justification",
    "Status",
    "Depth",
    "Owner",
    "Implementation",
    "Linked",
    "Approved",
  ]);
  head.font = { bold: true };
  head.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE6F2F1" } }));
  for (const r of soa.rows)
    ws.addRow([
      r.refId,
      r.title,
      r.theme,
      r.applicable ? "Yes" : "No",
      r.justification,
      r.status,
      r.depth,
      r.owner,
      r.implementation,
      r.linked.join("\n"),
      r.approved ? "Yes" : "",
    ]);
  [10, 45, 25, 11, 40, 14, 7, 20, 40, 40, 9].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: "frozen", ySplit: head.number }];
  ws.autoFilter = { from: { row: head.number, column: 1 }, to: { row: head.number, column: 11 } };
  return new Blob([await wb.xlsx.writeBuffer()], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function Soa() {
  const { t } = useTranslation();
  const fws = useFrameworks();
  const org = useOp<{ name: string }>("org.get");
  const [fw, setFw] = useState("");
  const frameworkId = fw || fws.data?.find((f) => f.urn.includes("iso27001"))?.id || fws.data?.[0]?.id || "";
  const soa = useOp<Soa>("soa.get", { frameworkId }, { enabled: !!frameworkId });
  const [filter, setFilter] = useState("");
  const brand = useBranding();
  const rows = (soa.data?.rows ?? []).filter(
    (r) =>
      !filter ||
      (filter === "excluded"
        ? !r.applicable
        : filter === "missing"
          ? !r.applicable && !r.justification
          : r.applicable),
  );
  const { pageRows, pager, setShowAll } = usePaged(rows, `${frameworkId}|${filter}`);
  // The printed SoA must contain every row, not just the page on screen.
  useEffect(() => {
    const before = () => setShowAll(true);
    const after = () => setShowAll(false);
    addEventListener("beforeprint", before);
    addEventListener("afterprint", after);
    return () => {
      removeEventListener("beforeprint", before);
      removeEventListener("afterprint", after);
    };
  }, [setShowAll]);
  if (!fws.data) return <Spinner />;
  const file = `soa-${new Date().toISOString().slice(0, 10)}`;
  return (
    <div>
      <PageHeader
        title={t("nav.soa")}
        subtitle={t("soa.subtitle")}
        actions={
          soa.data && (
            <div className="flex gap-2 print:hidden">
              <Button
                onClick={async () =>
                  downloadBlob(await toXlsx(soa.data!, org.data?.name ?? "", brand.name), `${file}.xlsx`)
                }
              >
                XLSX
              </Button>
              <Button
                onClick={() =>
                  downloadBlob(new Blob([soaToCsv(soa.data!)], { type: "text/csv" }), `${file}.csv`)
                }
              >
                CSV
              </Button>
              <Button onClick={() => window.print()}>{t("common.print")}</Button>
            </div>
          )
        }
      />
      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        <Select
          aria-label={t("frameworks.name")}
          value={frameworkId}
          onChange={(e) => setFw(e.target.value)}
          options={fws.data.filter((f) => f.enabled).map((f) => ({ value: f.id, label: f.name }))}
        />
        <Select
          aria-label={t("common.filter")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          options={[
            { value: "", label: t("soa.all") },
            { value: "applicable", label: t("soa.applicable") },
            { value: "excluded", label: t("soa.excluded") },
            { value: "missing", label: t("soa.missing") },
          ]}
        />
      </div>
      {!soa.data ? (
        <Spinner />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label={t("soa.controls")} value={soa.data.summary.total} />
            <Stat label={t("soa.applicable")} value={soa.data.summary.applicable} />
            <Stat
              label={t("soa.implemented")}
              value={`${soa.data.summary.implemented}/${soa.data.summary.applicable}`}
              tone="ok"
            />
            <Stat
              label={t("soa.missing")}
              value={soa.data.summary.missingJustification}
              tone={soa.data.summary.missingJustification ? "bad" : "ok"}
            />
          </div>
          <Card padded={false}>
            <Table
              head={[
                t("soa.ref"),
                t("soa.title"),
                t("soa.applicableShort"),
                t("soa.justification"),
                t("requirements.status"),
                t("requirement.depth"),
                t("requirements.owner"),
                t("soa.linked"),
              ]}
            >
              {pageRows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                    <Link href={`/requirements/${r.id}`} className="hover:underline">
                      {r.refId}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-sm">{r.title}</td>
                  <td className="px-3 py-2">
                    {r.applicable ? (
                      <Badge tone="green">{t("common.yes")}</Badge>
                    ) : (
                      <Badge>{t("common.no")}</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.justification || (!r.applicable && <Badge tone="red">{t("soa.missingShort")}</Badge>)}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="px-3 py-2">
                    <DepthBadge depth={r.depth} />
                  </td>
                  <td className="px-3 py-2 text-xs">{r.owner}</td>
                  <td className="px-3 py-2 text-xs text-ink-muted">
                    {r.linked.slice(0, 3).join("; ")}
                    {r.linked.length > 3 && ` +${r.linked.length - 3}`}
                  </td>
                </tr>
              ))}
            </Table>
            {pager}
          </Card>
          {soa.data.framework.copyright && (
            <p className="mt-2 text-[11px] text-ink-faint">{soa.data.framework.copyright}</p>
          )}
        </>
      )}
    </div>
  );
}

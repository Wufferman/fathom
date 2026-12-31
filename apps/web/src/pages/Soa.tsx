import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TableSheet } from "@fathom/formats";
import {
  Badge,
  Menu,
  MenuItem,
  Card,
  PageHeader,
  Select,
  Spinner,
  Stat,
  StatusBadge,
  Table,
  useBranding,
  usePaged,
  useOp,
  Link,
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
  const { writeXlsx, XLSX_TYPE } = await import("@fathom/formats");
  const above: TableSheet["rows"] = [
    { look: "title", cells: [`${orgName} — Statement of Applicability — ${soa.framework.name}`] },
    [`Generated ${soa.generatedAt.slice(0, 10)}`],
    ...(soa.framework.copyright ? [{ look: "note" as const, cells: [soa.framework.copyright] }] : []),
    [],
  ];
  const head = [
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
  ];
  const rows = soa.rows.map((r) => [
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
  const sheet = {
    name: "Statement of Applicability",
    rows: [...above, { look: "head" as const, cells: head }, ...rows],
    headRow: above.length + 1,
    widths: [10, 45, 25, 11, 40, 14, 7, 20, 40, 40, 9],
  };
  return new Blob([await writeXlsx([sheet], { creator: product })], { type: XLSX_TYPE });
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
            <Menu label={`${t("common.export")} ▾`} title={t("common.export")}>
              <MenuItem
                onClick={async () =>
                  downloadBlob(await toXlsx(soa.data!, org.data?.name ?? "", brand.name), `${file}.xlsx`)
                }
              >
                XLSX
              </MenuItem>
              <MenuItem
                onClick={() =>
                  downloadBlob(new Blob([soaToCsv(soa.data!)], { type: "text/csv" }), `${file}.csv`)
                }
              >
                CSV
              </MenuItem>
              <MenuItem onClick={() => window.print()}>{t("common.print")}</MenuItem>
            </Menu>
          )
        }
      />
      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        <Select
          aria-label={t("frameworks.name")}
          value={frameworkId}
          onChange={(e) => setFw(e.target.value)}
          options={fws.data.filter((f) => f.enabled).map((f) => ({ value: f.id, label: f.name }))}
          className="w-auto"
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
          className="w-auto"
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
                      <span className="text-xs text-ink-faint">{t("common.yes")}</span>
                    ) : (
                      <Badge tone="amber">{t("common.no")}</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.justification || (!r.applicable && <Badge tone="red">{t("soa.missingShort")}</Badge>)}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="px-3 py-2">
                    <span className="text-xs text-ink-muted">{t(`depth.${r.depth}`)}</span>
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

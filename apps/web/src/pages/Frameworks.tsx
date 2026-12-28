import { useRef, useState } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { parse as parseYaml } from "yaml";
import {
  Badge,
  Button,
  Card,
  ErrorBox,
  PageHeader,
  Progress,
  Select,
  Spinner,
  Table,
  useApi,
  useCan,
  useMutateOp,
  useOp,
} from "@fathom/ui";
import { parseCsv } from "@fathom/preview";
import { useQueryClient } from "@tanstack/react-query";
import { useFrameworks } from "./Requirements";

interface Available {
  frameworks: {
    urn: string;
    name: string;
    version: string;
    packVersion: string;
    description?: string;
    copyright?: string | null;
    contentPolicy?: string;
    imported: boolean;
    importedVersion: string | null;
  }[];
  mappings: {
    urn: string;
    name: string;
    source: string;
    target: string;
    entries: number;
    imported: boolean;
  }[];
}

/** Parse an uploaded framework/mapping pack: JSON, YAML or CSV (ref_id,parent_ref,title,kind,tags). */
export function parsePackFile(name: string, text: string): unknown {
  if (/\.ya?ml$/i.test(name)) return parseYaml(text);
  if (/\.json$/i.test(name)) return JSON.parse(text);
  if (/\.csv$/i.test(name)) {
    const [head, ...rows] = parseCsv(text, 100_000);
    const idx = (k: string) => head!.findIndex((h) => h.trim().toLowerCase() === k);
    const [ri, pi, ti, ki, gi] = ["ref_id", "parent_ref", "title", "kind", "tags"].map(idx);
    if (ri! < 0 || ti! < 0) throw new Error("CSV needs ref_id and title columns");
    const base = name.replace(/\.csv$/i, "");
    type N = { refId: string; title: string; kind: string; tags?: string[]; children: N[] };
    const nodes = new Map<string, N>();
    const roots: N[] = [];
    for (const r of rows) {
      if (!r[ri!]) continue;
      const n: N = {
        refId: r[ri!]!.trim(),
        title: r[ti!]!.trim(),
        kind: (ki! >= 0 && r[ki!]?.trim()) || "control",
        tags:
          gi! >= 0 && r[gi!]
            ? r[gi!]!.split(/[;|]/)
                .map((s) => s.trim())
                .filter(Boolean)
            : undefined,
        children: [],
      };
      nodes.set(n.refId, n);
      const parent = pi! >= 0 && r[pi!] ? nodes.get(r[pi!]!.trim()) : undefined;
      (parent ? parent.children : roots).push(n);
    }
    const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return {
      type: "framework",
      urn: `urn:custom:${slug}`,
      refId: slug,
      name: base,
      version: "1",
      packVersion: "1",
      copyright: "Organisation-provided content",
      license: "proprietary",
      contentPolicy: "full-text",
      nodes: roots,
    };
  }
  throw new Error("Unsupported file type (use .json, .yaml or .csv)");
}

async function readUserTextRows(file: File): Promise<{ refId: string; text: string }[]> {
  let table: string[][];
  if (/\.xlsx$/i.test(file.name)) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets[0]!;
    table = [];
    ws.eachRow((row) => table.push([String(row.getCell(1).text ?? ""), String(row.getCell(2).text ?? "")]));
  } else table = parseCsv(await file.text(), 100_000);
  const first = table[0]?.[0]?.toLowerCase().replace(/[^a-z]/g, "");
  if (first === "refid" || first === "ref" || first === "id") table = table.slice(1);
  return table
    .filter((r) => r[0]?.trim() && r[1] !== undefined)
    .map((r) => ({ refId: r[0]!.trim(), text: r[1]! }));
}

export function Frameworks() {
  const { t } = useTranslation();
  const can = useCan();
  const api = useApi();
  const qc = useQueryClient();
  const fws = useFrameworks();
  const avail = useOp<Available>("packs.available");
  const importBundled = useMutateOp("packs.importBundled");
  const setEnabled = useMutateOp("frameworks.setEnabled");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [utFw, setUtFw] = useState("");
  const packInput = useRef<HTMLInputElement>(null);
  const textInput = useRef<HTMLInputElement>(null);
  const admin = can("admin.frameworks");
  if (!fws.data || !avail.data) return <Spinner />;

  const uploadPack = async (f: File) => {
    setErr(null);
    setMsg(null);
    try {
      const pack = parsePackFile(f.name, await f.text());
      await api.call("frameworks.import", { pack });
      setMsg(t("frameworks.importedOk", { name: f.name }));
    } catch (e) {
      setErr(e);
    }
    await qc.invalidateQueries();
  };
  const uploadText = async (f: File) => {
    setErr(null);
    setMsg(null);
    try {
      const rows = await readUserTextRows(f);
      const r = await api.call<{ updated: number; unknown: string[] }>("requirements.importUserText", {
        frameworkId: utFw || fws.data![0]!.id,
        rows,
      });
      setMsg(t("frameworks.userTextOk", { updated: r.updated, unknown: r.unknown.length }));
    } catch (e) {
      setErr(e);
    }
    await qc.invalidateQueries();
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t("nav.frameworks")} subtitle={t("frameworks.subtitle")} />
      <ErrorBox error={err ?? importBundled.error} />
      {msg && (
        <p
          role="status"
          className="rounded-md bg-accent-50 p-2 text-sm text-accent-800 dark:bg-accent-800/20 dark:text-accent-200"
        >
          {msg}
        </p>
      )}
      <Card title={t("frameworks.active")} padded={false}>
        <Table
          head={[
            t("frameworks.name"),
            t("frameworks.version"),
            t("frameworks.progress"),
            t("frameworks.enabled"),
          ]}
        >
          {fws.data.map((f) => (
            <tr key={f.id}>
              <td className="px-3 py-2">
                <Link href={`/requirements?fw=${f.id}`} className="font-medium hover:underline">
                  {f.name}
                </Link>
                <div className="text-[11px] text-ink-faint">{(f as { copyright?: string }).copyright}</div>
              </td>
              <td className="px-3 py-2 text-xs">
                {(f as { version?: string }).version} · pack {(f as { pack_version?: string }).pack_version}
              </td>
              <td className="w-48 px-3 py-2">
                <Progress value={f.implemented} total={f.total} />
              </td>
              <td className="px-3 py-2">
                <input
                  type="checkbox"
                  aria-label={t("frameworks.enabled")}
                  disabled={!admin}
                  checked={f.enabled}
                  onChange={(e) => setEnabled.mutate({ id: f.id, enabled: e.target.checked })}
                />
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t("frameworks.library")}>
          <ul className="divide-y divide-line">
            {avail.data.frameworks.map((p) => {
              const update = p.imported && p.importedVersion !== p.packVersion;
              return (
                <li key={p.urn} className="flex items-start gap-3 py-2">
                  <div className="flex-1">
                    <div className="text-sm font-medium">
                      {p.name}{" "}
                      {p.contentPolicy === "structure-only" && (
                        <Badge tone="amber" title={t("frameworks.structureOnlyHelp")}>
                          {t("frameworks.structureOnly")}
                        </Badge>
                      )}
                    </div>
                    {p.description && <div className="text-xs text-ink-muted">{p.description}</div>}
                  </div>
                  {p.imported && !update ? (
                    <Badge tone="green">{t("frameworks.imported")}</Badge>
                  ) : (
                    admin && (
                      <Button size="sm" onClick={() => importBundled.mutate({ urn: p.urn })}>
                        {update ? t("frameworks.update") : t("frameworks.import")}
                      </Button>
                    )
                  )}
                </li>
              );
            })}
          </ul>
          <h4 className="mt-4 text-xs font-semibold uppercase text-ink-muted">{t("frameworks.mappings")}</h4>
          <ul className="divide-y divide-line">
            {avail.data.mappings.map((m) => (
              <li key={m.urn} className="flex items-center gap-3 py-2 text-sm">
                <span className="flex-1">
                  {m.name} <span className="text-xs text-ink-faint">({m.entries})</span>
                </span>
                {m.imported ? (
                  <Badge tone="green">{t("frameworks.imported")}</Badge>
                ) : (
                  admin && (
                    <Button size="sm" onClick={() => importBundled.mutate({ urn: m.urn })}>
                      {t("frameworks.import")}
                    </Button>
                  )
                )}
              </li>
            ))}
          </ul>
        </Card>
        {admin && (
          <div className="space-y-4">
            <Card title={t("frameworks.uploadPack")}>
              <p className="mb-2 text-sm text-ink-muted">{t("frameworks.uploadHelp")}</p>
              <input
                ref={packInput}
                type="file"
                accept=".json,.yaml,.yml,.csv"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && void uploadPack(e.target.files[0])}
              />
              <Button onClick={() => packInput.current?.click()}>{t("frameworks.chooseFile")}</Button>
            </Card>
            <Card title={t("frameworks.userText")}>
              <p className="mb-2 text-sm text-ink-muted">{t("frameworks.userTextHelp")}</p>
              <div className="flex gap-2">
                <Select
                  aria-label={t("frameworks.name")}
                  value={utFw}
                  onChange={(e) => setUtFw(e.target.value)}
                  options={fws.data.map((f) => ({ value: f.id, label: f.name }))}
                />
                <input
                  ref={textInput}
                  type="file"
                  accept=".csv,.xlsx"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && void uploadText(e.target.files[0])}
                />
                <Button onClick={() => textInput.current?.click()}>{t("frameworks.chooseFile")}</Button>
              </div>
              <p className="mt-2 text-xs text-ink-faint">{t("explain.licenseNote")}</p>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

import { useRef, useState } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import type { ModuleUi } from "@fathom/module-sdk";
import {
  Badge,
  Button,
  Card,
  ErrorBox,
  PageHeader,
  Select,
  Spinner,
  Stat,
  StatusBadge,
  formatDate,
  isOverdue,
  useCan,
  useEnabled,
  useMutateOp,
  useOp,
} from "@fathom/ui";

interface Summary {
  feed: string | null;
  source: { name: string; url: string | null; components: number } | null;
  notify: string[];
  uncheckable: number;
  components: number;
  watched: number;
  open: number;
  kev: number;
  overdue: number;
  lastChecked: string | null;
  bySeverity: Record<string, number>;
  top: { id: string; title: string; severity: string; kev: boolean; due_at: string | null; status: string }[];
}
interface CheckResult {
  checked: number;
  created: number;
  updated: number;
  resolved: number;
  notified?: number;
}
interface SyncResult {
  created: number;
  updated: number;
  unwatched: number;
  errors: string[];
}

/** "Check now": refresh components from the architecture source first (when there is one), then check. */
function CheckButton({ componentId, source }: { componentId?: string; source?: string | null }) {
  const { t } = useTranslation();
  const can = useCan();
  const sync = useMutateOp<SyncResult>("vulns.sync");
  const run = useMutateOp<CheckResult>("vulns.check");
  if (!can("vulnerabilities.write")) return null;
  const busy = sync.isPending || run.isPending;
  const go = async () => {
    sync.reset();
    if (source && !componentId) await sync.mutateAsync({}).catch(() => null);
    run.mutate(componentId ? { componentId } : {});
  };
  const error = (run.error ?? sync.error) as Error | null;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button variant="primary" size="sm" disabled={busy} onClick={() => void go()}>
        {busy ? t("vulns.checking") : t("vulns.checkNow")}
      </Button>
      {sync.data && (
        <span className="text-xs text-ink-muted">
          {t("vulns.synced", { ...sync.data, source })}
          {sync.data.errors.length ? ` (${sync.data.errors.join("; ")})` : ""} ·
        </span>
      )}
      {run.data && (
        <span role="status" className="text-xs text-ink-muted">
          {t("vulns.result", { ...run.data })}
          {run.data.notified ? ` · ${t("vulns.notified", { count: run.data.notified })}` : ""}
        </span>
      )}
      {error ? <span className="text-xs text-red-700">{error.message}</span> : null}
    </span>
  );
}

function SbomImport() {
  const { t } = useTranslation();
  const enabled = useEnabled();
  const assets = useOp<{ id: string; name: string }[]>("asset.list", {}, { enabled: enabled("assets") });
  const [assetId, setAssetId] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const imp = useMutateOp<{ found: number; created: number; skipped: number }>("vulns.importSbom");
  const [err, setErr] = useState<unknown>(null);
  const upload = async (f: File) => {
    setErr(null);
    try {
      imp.mutate({ sbom: JSON.parse(await f.text()), assetId: assetId || null });
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Card title={t("vulns.sbom")}>
      <p className="mb-2 text-sm text-ink-muted">{t("vulns.sbomHelp")}</p>
      <ErrorBox error={err ?? imp.error} />
      <div className="flex flex-wrap items-center gap-2">
        {enabled("assets") && (
          <Select
            aria-label={t("vulns.asset")}
            value={assetId}
            onChange={(e) => setAssetId(e.target.value)}
            placeholder={t("vulns.noAsset")}
            options={(assets.data ?? []).map((a) => ({ value: a.id, label: a.name }))}
          />
        )}
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])}
        />
        <Button onClick={() => file.current?.click()}>{t("frameworks.chooseFile")}</Button>
      </div>
      {imp.data && (
        <p role="status" className="mt-2 text-sm">
          {t("vulns.sbomResult", { ...imp.data })}
        </p>
      )}
    </Card>
  );
}

function TopList({ rows }: { rows: Summary["top"] }) {
  const { t, i18n } = useTranslation();
  if (!rows.length) return <p className="text-sm text-ink-faint">{t("vulns.none")}</p>;
  return (
    <ul className="divide-y divide-line text-sm">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center gap-2 py-1.5">
          <StatusBadge status={r.severity} />
          {r.kev && (
            <Badge tone="red" title={t("vulns.kevHelp")}>
              KEV
            </Badge>
          )}
          <Link href={`/vulnerabilities/${r.id}`} className="flex-1 truncate hover:underline">
            {r.title}
          </Link>
          <span className={`text-xs ${isOverdue(r.due_at) ? "font-medium text-red-600" : "text-ink-faint"}`}>
            {formatDate(r.due_at, i18n.language)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function WatchPage() {
  const { t, i18n } = useTranslation();
  const s = useOp<Summary>("vulns.summary");
  if (!s.data) return <Spinner />;
  const d = s.data;
  return (
    <div className="space-y-4">
      <PageHeader
        title={t("nav.cveWatch")}
        subtitle={t("vulns.subtitle")}
        actions={<CheckButton source={d.source?.name} />}
      />
      <div className="space-y-0.5 text-xs text-ink-muted">
        <p>
          {d.feed ? t("vulns.feed", { feed: d.feed }) : t("vulns.noFeed")} · {t("vulns.lastChecked")}:{" "}
          {d.lastChecked ? formatDate(d.lastChecked, i18n.language) : "—"}
        </p>
        <p>
          {d.source
            ? t("vulns.sourceLine", { source: d.source.name, count: d.source.components })
            : t("vulns.noSource")}{" "}
          {d.source?.url && (
            <a
              href={d.source.url}
              target="_blank"
              rel="noreferrer noopener"
              className="text-accent-700 hover:underline dark:text-accent-300"
            >
              ↗
            </a>
          )}
        </p>
        <p>
          {d.notify.length ? t("vulns.notifyOn", { channels: d.notify.join(", ") }) : t("vulns.notifyOff")}
        </p>
        {d.uncheckable > 0 && (
          <p>
            <Link href="/vulnerabilities/components" className="hover:underline">
              {t("vulns.uncheckable", { count: d.uncheckable })}
            </Link>
          </p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label={t("vulns.open")} value={d.open} tone={d.open ? "warn" : "ok"} href="/vulnerabilities" />
        <Stat label={t("vulns.kev")} value={d.kev} tone={d.kev ? "bad" : "ok"} />
        <Stat label={t("vulns.overdue")} value={d.overdue} tone={d.overdue ? "bad" : "ok"} />
        <Stat
          label={t("status.critical")}
          value={d.bySeverity.critical ?? 0}
          tone={d.bySeverity.critical ? "bad" : "ok"}
        />
        <Stat
          label={t("vulns.components")}
          value={`${d.watched}/${d.components}`}
          href="/vulnerabilities/components"
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={t("vulns.top")} className="lg:col-span-2">
          <TopList rows={d.top} />
        </Card>
        <SbomImport />
      </div>
    </div>
  );
}

function ComponentFindings({ componentId }: { componentId: string }) {
  const { t, i18n } = useTranslation();
  const rows = useOp<any[]>("vulnerability.list", {});
  const mine = (rows.data ?? []).filter((r) => r.component_id === componentId);
  return (
    <Card title={t("entity.vulnerability_plural")} actions={<CheckButton componentId={componentId} />}>
      {mine.length === 0 ? (
        <p className="text-sm text-ink-faint">{t("vulns.none")}</p>
      ) : (
        <ul className="divide-y divide-line text-sm">
          {mine.map((r) => (
            <li key={r.id} className="flex items-center gap-2 py-1.5">
              <StatusBadge status={r.severity} />
              {r.kev && <Badge tone="red">KEV</Badge>}
              <Link href={`/vulnerabilities/${r.id}`} className="flex-1 truncate hover:underline">
                {r.cve_id ?? r.title}
              </Link>
              <StatusBadge status={r.status} />
              <span className="text-xs text-ink-faint">{formatDate(r.due_at, i18n.language)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function FindingExtra({ row }: { row: Record<string, unknown> }) {
  const { t } = useTranslation();
  const url = typeof row.url === "string" && /^https?:\/\//.test(row.url) ? row.url : null;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {row.kev ? <Badge tone="red">{t("vulns.kevLong")}</Badge> : null}
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noreferrer noopener"
            className="text-accent-700 hover:underline dark:text-accent-300"
          >
            {t("vulns.advisory")} ↗
          </a>
        )}
        {row.fixed_version ? <span>{t("vulns.upgradeTo", { v: String(row.fixed_version) })}</span> : null}
      </div>
    </Card>
  );
}

/** Shown on the technical-vulnerability requirement (ISO/IEC 27001 A.8.8). */
function RequirementPanel() {
  const { t } = useTranslation();
  const s = useOp<Summary>("vulns.summary", {});
  if (!s.data) return <Spinner />;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">{t("nav.cveWatch")}</h3>
        <Link
          href="/vulnerabilities/watch"
          className="text-xs text-accent-700 hover:underline dark:text-accent-300"
        >
          {t("common.open")}
        </Link>
      </div>
      <p className="mb-2 text-sm text-ink-muted">
        {t("vulns.panel", {
          open: s.data.open,
          kev: s.data.kev,
          overdue: s.data.overdue,
          components: s.data.watched,
        })}
      </p>
      <TopList rows={s.data.top.slice(0, 5)} />
    </div>
  );
}

export const vulnerabilitiesUi: ModuleUi = {
  moduleId: "vulnerabilities",
  nav: [
    { to: "/vulnerabilities/watch", label: "nav.cveWatch", icon: "⚠", group: "work" },
    {
      to: "/vulnerabilities/components",
      label: "nav.components",
      icon: "⧉",
      group: "work",
      minExperience: "standard",
    },
  ],
  pages: [{ path: "/vulnerabilities/watch", component: () => <WatchPage /> }],
  entityPages: ["component", "vulnerability"],
  entityExtras: {
    component: ({ id }) => <ComponentFindings componentId={id} />,
    vulnerability: ({ row }) => <FindingExtra row={row} />,
  },
  requirementPanels: [
    {
      id: "vulns",
      title: "nav.cveWatch",
      minDepth: 2,
      appliesTo: (r) => /iso27001/.test(r.frameworkUrn) && /^(A\.)?8\.8$/.test(r.refId),
      component: () => <RequirementPanel />,
    },
  ],
};
export default vulnerabilitiesUi;

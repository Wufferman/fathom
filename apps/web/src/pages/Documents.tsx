import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  History,
  Input,
  LinksPanel,
  Menu,
  MenuItem,
  Modal,
  PageHeader,
  Select,
  Spinner,
  StatusBadge,
  Table,
  Tabs,
  UserName,
  UserSelect,
  formatDate,
  isOverdue,
  useApi,
  useCan,
  useMutateOp,
  useOp,
  Link,
  useLocation,
} from "@fathom/ui";
import { DocumentPreview } from "@fathom/preview";
import { DOC_TYPES, type ExternalDocument, type ExternalFolder, type ExternalVersion } from "@fathom/core";

interface ExtRef {
  id: string;
  connector_id: string;
  external_id: string;
  version_id: string | null;
  follow_latest: boolean;
  title: string;
  mime_type: string | null;
  last_seen_version: string | null;
  status: string | null;
  web_url: string | null;
  pinned_at: string | null;
}
interface Doc {
  id: string;
  kind: "internal" | "external";
  title: string;
  doc_type: string;
  owner_id: string | null;
  classification: string | null;
  next_review_at: string | null;
  review_cycle_months: number | null;
  status: string;
  version_label: string | null;
  body: string | null;
  externalRef: ExtRef | null;
}
interface ConnectorInfo {
  id: string;
  name: string;
  kind: string;
}

/** A pinned reference is outdated when the connector reports a newer version than the pinned one. */
const newerAvailable = (r: ExtRef | null) =>
  !!r && !r.follow_latest && !!r.version_id && !!r.last_seen_version && r.last_seen_version !== r.version_id;

export function Documents() {
  const { t, i18n } = useTranslation();
  const can = useCan();
  const [kind, setKind] = useState<"" | "internal" | "external">("");
  const docs = useOp<Doc[]>("documents.list", kind ? { kind } : {});
  const refresh = useMutateOp("externalRefs.refresh");
  const [adding, setAdding] = useState<"internal" | "external" | null>(null);
  const [q, setQ] = useState("");
  const list = (docs.data ?? []).filter((d) => !q || d.title.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <PageHeader
        title={t("nav.documents")}
        subtitle={t("documents.subtitle")}
        actions={
          <>
            {can("documents.write") && (
              <Button variant="primary" onClick={() => setAdding("internal")}>
                {t("documents.new")}
              </Button>
            )}
            <Menu title={t("common.more")}>
              {can("documents.write") && (
                <MenuItem onClick={() => setAdding("external")}>{t("documents.linkQms")}</MenuItem>
              )}
              <MenuItem onClick={() => refresh.mutate({})} disabled={refresh.isPending}>
                {t("documents.checkUpdates")}
              </MenuItem>
            </Menu>
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs
          value={kind}
          onChange={setKind}
          items={[
            { value: "", label: t("common.all") },
            { value: "internal", label: t("documents.internal") },
            { value: "external", label: t("documents.external") },
          ]}
        />
        <Input
          aria-label={t("common.search")}
          placeholder={t("common.search")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="max-w-xs"
        />
      </div>
      {docs.isLoading ? (
        <Spinner />
      ) : list.length === 0 ? (
        <EmptyState title={t("documents.empty")} />
      ) : (
        <Card padded={false}>
          <Table
            head={[
              t("field.title"),
              t("field.doc_type"),
              t("field.status"),
              t("field.owner_id"),
              t("field.next_review_at"),
              t("documents.source"),
            ]}
          >
            {list.map((d) => (
              <tr key={d.id}>
                <td className="px-3 py-2">
                  <Link href={`/documents/${d.id}`} className="font-medium hover:underline">
                    {d.title}
                  </Link>
                  {newerAvailable(d.externalRef) && (
                    <>
                      {" "}
                      <Badge tone="amber">{t("documents.newer")}</Badge>
                    </>
                  )}
                </td>
                <td className="px-3 py-2 text-sm">
                  {t(`docType.${d.doc_type}`, { defaultValue: d.doc_type })}
                </td>
                <td className="px-3 py-2">
                  <StatusBadge status={d.externalRef?.status ?? d.status} />
                </td>
                <td className="px-3 py-2 text-sm">
                  <UserName id={d.owner_id} />
                </td>
                <td className={`px-3 py-2 text-sm ${isOverdue(d.next_review_at) ? "text-red-600" : ""}`}>
                  {formatDate(d.next_review_at, i18n.language)}
                </td>
                <td className="px-3 py-2 text-xs">
                  {d.externalRef ? (
                    <>
                      QMS ·{" "}
                      {d.externalRef.follow_latest
                        ? t("documents.followLatest")
                        : t("documents.pinnedTo", { v: d.externalRef.version_id })}
                    </>
                  ) : (
                    t("documents.internal")
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {adding === "internal" && <InternalDocForm onClose={() => setAdding(null)} />}
      {adding === "external" && <ConnectorPicker onClose={() => setAdding(null)} />}
    </div>
  );
}

function InternalDocForm({ onClose, doc }: { onClose: () => void; doc?: Doc }) {
  const { t } = useTranslation();
  const [, navigate] = useLocation();
  const [v, setV] = useState({
    title: doc?.title ?? "",
    docType: doc?.doc_type ?? "policy",
    ownerId: doc?.owner_id ?? null,
    status: doc?.status ?? "draft",
    versionLabel: doc?.version_label ?? "",
    reviewCycleMonths: doc?.review_cycle_months ?? 12,
    body: doc?.body ?? "",
    classification: doc?.classification ?? "internal",
  });
  const save = useMutateOp<{ id: string }>(doc ? "documents.update" : "documents.create", {
    onSuccess: (r) => {
      onClose();
      if (!doc) navigate(`/documents/${r.id}`);
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={doc ? t("common.edit") : t("documents.new")}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button
            variant="primary"
            disabled={!v.title || save.isPending}
            onClick={() =>
              save.mutate({ ...(doc ? { id: doc.id } : {}), ...v, versionLabel: v.versionLabel || null })
            }
          >
            {t("common.save")}
          </Button>
        </>
      }
    >
      <ErrorBox error={save.error} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label={t("field.title")} htmlFor="dt">
            <Input
              id="dt"
              autoFocus
              value={v.title}
              onChange={(e) => setV({ ...v, title: e.target.value })}
            />
          </Field>
        </div>
        <Field label={t("field.doc_type")} htmlFor="dty">
          <Select
            id="dty"
            value={v.docType}
            onChange={(e) => setV({ ...v, docType: e.target.value })}
            options={DOC_TYPES.map((x) => ({ value: x, label: t(`docType.${x}`, { defaultValue: x }) }))}
          />
        </Field>
        <Field label={t("field.status")} htmlFor="dst">
          <Select
            id="dst"
            value={v.status}
            onChange={(e) => setV({ ...v, status: e.target.value })}
            options={["draft", "in_review", "approved", "retired"].map((x) => ({
              value: x,
              label: t(`status.${x}`),
            }))}
          />
        </Field>
        <Field label={t("field.owner_id")} htmlFor="dow">
          <UserSelect id="dow" value={v.ownerId} onChange={(x) => setV({ ...v, ownerId: x })} />
        </Field>
        <Field label={t("field.classification")} htmlFor="dcl">
          <Select
            id="dcl"
            value={v.classification}
            onChange={(e) => setV({ ...v, classification: e.target.value })}
            options={["public", "internal", "confidential", "restricted"].map((x) => ({
              value: x,
              label: t(`enum.${x}`, { defaultValue: x }),
            }))}
          />
        </Field>
        <Field label={t("field.version_label")} htmlFor="dvl">
          <Input
            id="dvl"
            value={v.versionLabel}
            onChange={(e) => setV({ ...v, versionLabel: e.target.value })}
          />
        </Field>
        <Field label={t("requirement.reviewCycle")} htmlFor="drc">
          <Input
            id="drc"
            type="number"
            min={1}
            max={60}
            value={v.reviewCycleMonths ?? ""}
            onChange={(e) => setV({ ...v, reviewCycleMonths: Number(e.target.value) || 12 })}
          />
        </Field>
        <div className="sm:col-span-2">
          <Field label={t("field.body")} help={t("documents.bodyHelp")} htmlFor="dbd">
            <textarea
              id="dbd"
              rows={8}
              className="w-full rounded-md border border-line bg-surface p-2 font-mono text-sm"
              value={v.body}
              onChange={(e) => setV({ ...v, body: e.target.value })}
            />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

/** Browse or search a QMS connector, preview a document and pin a version or follow latest. */
export function ConnectorPicker({
  onClose,
  onPicked,
}: {
  onClose: () => void;
  onPicked?: (docId: string) => void;
}) {
  const { t } = useTranslation();
  const api = useApi();
  const [, navigate] = useLocation();
  const connectors = useOp<ConnectorInfo[]>("connectors.list");
  const [cid, setCid] = useState("");
  const connectorId = cid || connectors.data?.[0]?.id || "";
  const [folder, setFolder] = useState<{ id: string | null; name: string }[]>([{ id: null, name: "/" }]);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const current = folder[folder.length - 1]!;
  const children = useOp<{ items: (ExternalFolder | ExternalDocument)[] }>(
    "connectors.children",
    { id: connectorId, ...(current.id ? { folderId: current.id } : {}) },
    { enabled: !!connectorId && !search },
  );
  const results = useOp<(ExternalFolder | ExternalDocument)[]>(
    "connectors.search",
    { id: connectorId, q: search },
    { enabled: !!connectorId && !!search },
  );
  const [sel, setSel] = useState<ExternalDocument | null>(null);
  const detail = useOp<{ document: ExternalDocument; versions: ExternalVersion[] }>(
    "connectors.document",
    { id: connectorId, externalId: sel?.externalId ?? "" },
    { enabled: !!sel },
  );
  const [mode, setMode] = useState<"follow" | "pin">("pin");
  const [version, setVersion] = useState("");
  const [docType, setDocType] = useState("procedure");
  const create = useMutateOp<{ id: string }>("documents.create", {
    onSuccess: (r) => {
      onClose();
      if (onPicked) onPicked(r.id);
      else navigate(`/documents/${r.id}`);
    },
  });
  const items = search ? (results.data ?? []) : (children.data?.items ?? []);
  const versionId = version || detail.data?.document.latestVersionId || "";
  if (connectors.data && connectors.data.length === 0)
    return (
      <Modal open onClose={onClose} title={t("documents.linkQms")}>
        <p className="text-sm">{t("setup.noConnectors")}</p>
      </Modal>
    );
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={t("documents.linkQms")}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button
            variant="primary"
            disabled={!sel || create.isPending}
            onClick={() =>
              sel &&
              create.mutate({
                title: sel.name,
                docType,
                status: "approved",
                external: {
                  connectorId,
                  externalId: sel.externalId,
                  followLatest: mode === "follow",
                  versionId: mode === "pin" ? versionId : null,
                },
              })
            }
          >
            {t("documents.link")}
          </Button>
        </>
      }
    >
      <ErrorBox error={create.error ?? children.error ?? results.error} />
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <div className="mb-2 flex gap-2">
            {(connectors.data?.length ?? 0) > 1 && (
              <Select
                aria-label={t("connectors.connector")}
                value={connectorId}
                onChange={(e) => {
                  setCid(e.target.value);
                  setFolder([{ id: null, name: "/" }]);
                }}
                options={(connectors.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
              />
            )}
            <form
              className="flex flex-1 gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setSearch(q.trim());
              }}
            >
              <Input
                aria-label={t("common.search")}
                placeholder={t("common.search")}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  if (!e.target.value) setSearch("");
                }}
              />
            </form>
          </div>
          {!search && (
            <nav aria-label="breadcrumb" className="mb-2 flex flex-wrap gap-1 text-xs">
              {folder.map((f, i) => (
                <button
                  key={i}
                  className="text-accent-700 hover:underline dark:text-accent-300"
                  onClick={() => setFolder(folder.slice(0, i + 1))}
                >
                  {f.name}
                  {i < folder.length - 1 && " ›"}
                </button>
              ))}
            </nav>
          )}
          <ul
            className="max-h-80 divide-y divide-line overflow-auto rounded-md border border-line text-sm"
            data-testid="connector-items"
          >
            {(children.isLoading || results.isLoading) && (
              <li className="p-2">
                <Spinner />
              </li>
            )}
            {items.map((it) => (
              <li key={it.externalId}>
                <button
                  className={`flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-subtle ${sel?.externalId === it.externalId ? "bg-accent-50 dark:bg-accent-800/20" : ""}`}
                  onClick={() =>
                    it.kind === "folder"
                      ? setFolder([...folder, { id: it.externalId, name: it.name }])
                      : (setSel(it), setVersion(""))
                  }
                >
                  <span aria-hidden>{it.kind === "folder" ? "📁" : "📄"}</span>
                  <span className="flex-1">{it.name}</span>
                  {it.kind === "document" && it.status && <StatusBadge status={it.status} />}
                </button>
              </li>
            ))}
            {!children.isLoading && !results.isLoading && items.length === 0 && (
              <li className="p-3 text-ink-muted">{t("common.none")}</li>
            )}
          </ul>
        </div>
        <div>
          {!sel ? (
            <p className="text-sm text-ink-muted">{t("documents.pickHint")}</p>
          ) : !detail.data ? (
            <Spinner />
          ) : (
            <div className="space-y-3">
              <div className="font-medium">{detail.data.document.name}</div>
              <fieldset className="space-y-1 text-sm">
                <label className="flex items-center gap-2">
                  <input type="radio" checked={mode === "pin"} onChange={() => setMode("pin")} />{" "}
                  {t("documents.pin")}
                </label>
                {mode === "pin" && (
                  <Select
                    aria-label={t("documents.version")}
                    value={versionId}
                    onChange={(e) => setVersion(e.target.value)}
                    options={detail.data.versions.map((v) => ({
                      value: v.versionId,
                      label: `${v.label ?? v.versionId}${v.status ? ` · ${v.status}` : ""}${v.createdAt ? ` · ${v.createdAt.slice(0, 10)}` : ""}`,
                    }))}
                  />
                )}
                <label className="flex items-center gap-2">
                  <input type="radio" checked={mode === "follow"} onChange={() => setMode("follow")} />{" "}
                  {t("documents.followLatest")}
                </label>
                <p className="text-xs text-ink-faint">{t("documents.pinHelp")}</p>
              </fieldset>
              <Field label={t("field.doc_type")} htmlFor="pdt">
                <Select
                  id="pdt"
                  value={docType}
                  onChange={(e) => setDocType(e.target.value)}
                  options={DOC_TYPES.map((x) => ({
                    value: x,
                    label: t(`docType.${x}`, { defaultValue: x }),
                  }))}
                />
              </Field>
              <DocumentPreview
                key={`${sel.externalId}:${versionId}`}
                height={300}
                load={() =>
                  api.fetchContent({
                    connectorId,
                    externalId: sel.externalId,
                    versionId: mode === "pin" ? versionId : null,
                  })
                }
                labels={{ loading: t("common.loading") }}
              />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

async function fetchPdf(ref: ExtRef) {
  const q = ref.version_id ? `?version=${encodeURIComponent(ref.version_id)}` : "";
  const res = await fetch(
    `/api/connectors/${encodeURIComponent(ref.connector_id)}/documents/${encodeURIComponent(ref.external_id)}/pdf${q}`,
    { credentials: "same-origin" },
  );
  if (!res.ok) throw new Error(`PDF rendition unavailable (${res.status})`);
  return { blob: await res.blob(), mimeType: "application/pdf", fileName: `${ref.title}.pdf` };
}

export function DocumentDetail({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const can = useCan();
  const api = useApi();
  const [, navigate] = useLocation();
  const d = useOp<Doc>("documents.get", { id });
  const versions = useOp<{ versions: ExternalVersion[] }>(
    "connectors.document",
    { id: d.data?.externalRef?.connector_id ?? "", externalId: d.data?.externalRef?.external_id ?? "" },
    { enabled: !!d.data?.externalRef },
  );
  const updateRef = useMutateOp("externalRefs.update");
  const del = useMutateOp("documents.delete", { onSuccess: () => navigate("/documents") });
  const [editing, setEditing] = useState(false);
  if (d.isLoading) return <Spinner />;
  if (!d.data) return <ErrorBox error={d.error} />;
  const doc = d.data;
  const ref = doc.externalRef;
  const writable = can("documents.write");
  return (
    <div>
      <PageHeader
        crumbs={
          <Link href="/documents" className="hover:underline">
            {t("nav.documents")}
          </Link>
        }
        title={doc.title}
        actions={
          <>
            <StatusBadge status={ref?.status ?? doc.status} />
            {ref?.web_url && (
              <a
                className="text-sm text-accent-700 hover:underline dark:text-accent-300"
                href={ref.web_url}
                target="_blank"
                rel="noreferrer noopener"
              >
                {t("documents.openInQms")} ↗
              </a>
            )}
            {writable && doc.kind === "internal" && (
              <Button size="sm" onClick={() => setEditing(true)}>
                {t("common.edit")}
              </Button>
            )}
            {can("documents.write") && (
              <Button
                size="sm"
                variant="danger"
                onClick={() => confirm(t("common.confirmDelete")) && del.mutate({ id })}
              >
                {t("common.delete")}
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {ref ? (
            <>
              {newerAvailable(ref) && (
                <div
                  role="status"
                  className="flex items-center gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-900/20"
                >
                  <span className="flex-1">{t("documents.newerText", { v: ref.last_seen_version })}</span>
                  {writable && (
                    <Button
                      size="sm"
                      onClick={() => updateRef.mutate({ id: ref.id, versionId: ref.last_seen_version })}
                    >
                      {t("documents.pinNewer")}
                    </Button>
                  )}
                </div>
              )}
              <Card padded={false}>
                <DocumentPreview
                  key={`${ref.external_id}:${ref.version_id ?? "latest"}`}
                  load={() =>
                    api.fetchContent({
                      connectorId: ref.connector_id,
                      externalId: ref.external_id,
                      versionId: ref.follow_latest ? null : ref.version_id,
                    })
                  }
                  loadPdfRendition={api.runtime === "server" ? () => fetchPdf(ref) : undefined}
                  labels={{ loading: t("common.loading"), download: t("common.download") }}
                />
              </Card>
            </>
          ) : (
            <Card title={t("field.body")}>
              {doc.body ? (
                <pre className="whitespace-pre-wrap font-sans text-sm">{doc.body}</pre>
              ) : (
                <p className="text-sm text-ink-muted">{t("common.none")}</p>
              )}
            </Card>
          )}
          <Card>
            <LinksPanel type="document" id={id} title={t("documents.usedBy")} writePerm="documents.write" />
          </Card>
        </div>
        <div className="space-y-4">
          <Card title={t("common.details")}>
            <dl className="grid grid-cols-3 gap-y-2 text-sm">
              <dt className="text-ink-muted">{t("field.doc_type")}</dt>
              <dd className="col-span-2">{t(`docType.${doc.doc_type}`, { defaultValue: doc.doc_type })}</dd>
              <dt className="text-ink-muted">{t("field.owner_id")}</dt>
              <dd className="col-span-2">
                <UserName id={doc.owner_id} />
              </dd>
              <dt className="text-ink-muted">{t("field.classification")}</dt>
              <dd className="col-span-2">
                {doc.classification
                  ? t(`enum.${doc.classification}`, { defaultValue: doc.classification })
                  : "—"}
              </dd>
              <dt className="text-ink-muted">{t("field.next_review_at")}</dt>
              <dd className="col-span-2">{formatDate(doc.next_review_at, i18n.language)}</dd>
              {doc.version_label && (
                <>
                  <dt className="text-ink-muted">{t("field.version_label")}</dt>
                  <dd className="col-span-2">{doc.version_label}</dd>
                </>
              )}
            </dl>
          </Card>
          {ref && (
            <Card title={t("documents.qmsRef")}>
              <div className="space-y-2 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!writable}
                    checked={ref.follow_latest}
                    onChange={(e) =>
                      updateRef.mutate({
                        id: ref.id,
                        followLatest: e.target.checked,
                        ...(e.target.checked ? {} : { versionId: ref.last_seen_version }),
                      })
                    }
                  />{" "}
                  {t("documents.followLatest")}
                </label>
                {!ref.follow_latest && (
                  <Select
                    aria-label={t("documents.version")}
                    disabled={!writable}
                    value={ref.version_id ?? ""}
                    onChange={(e) => updateRef.mutate({ id: ref.id, versionId: e.target.value })}
                    options={(versions.data?.versions ?? []).map((v) => ({
                      value: v.versionId,
                      label: `${v.label ?? v.versionId}${v.status ? ` · ${v.status}` : ""}`,
                    }))}
                  />
                )}
                {ref.pinned_at && (
                  <p className="text-xs text-ink-faint">
                    {t("documents.pinnedAt", { date: formatDate(ref.pinned_at, i18n.language) })}
                  </p>
                )}
                <p className="text-xs text-ink-faint">
                  {t("documents.latestSeen")}: {ref.last_seen_version ?? "—"}
                </p>
              </div>
            </Card>
          )}
          <Card title={t("history.title")}>
            <History type="document" id={id} />
          </Card>
        </div>
      </div>
      {editing && <InternalDocForm doc={doc} onClose={() => setEditing(false)} />}
    </div>
  );
}

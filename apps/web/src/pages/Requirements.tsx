import { useDeferredValue, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Card,
  DepthBadge,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageHeader,
  Progress,
  Select,
  Spinner,
  StatusBadge,
  Textarea,
  UserName,
  cx,
  isOverdue,
  useCan,
  useMutateOp,
  useOp,
  usePaged,
  Link,
  useSearch,
} from "@fathom/ui";
import type { RequirementView } from "@fathom/core";

interface Fw {
  id: string;
  name: string;
  urn: string;
  enabled: boolean;
  total: number;
  implemented: number;
}

export function useFrameworks() {
  return useOp<Fw[]>("frameworks.list");
}

export function Requirements() {
  const { t } = useTranslation();
  const can = useCan();
  const search = new URLSearchParams(useSearch());
  const fws = useFrameworks();
  const enabled = (fws.data ?? []).filter((f) => f.enabled);
  const [fw, setFw] = useState<string>(search.get("fw") ?? "");
  const frameworkId = fw || enabled[0]?.id || "";
  const reqs = useOp<RequirementView[]>("requirements.list", { frameworkId }, { enabled: !!frameworkId });
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [depth, setDepth] = useState("");
  const [tag, setTag] = useState(search.get("tag") ?? "");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState(false);

  const tags = useMemo(() => [...new Set((reqs.data ?? []).flatMap((r) => r.tags))].sort(), [reqs.data]);
  // Filtering 10k rows on every keystroke would block typing; filter on a deferred copy of the query.
  const dq = useDeferredValue(q);
  const filtering = !!(dq || status || depth || tag);
  const visible = useMemo(() => {
    const all = reqs.data ?? [];
    const byId = new Map(all.map((r) => [r.id, r]));
    const level = (r: RequirementView) => {
      let n = 0;
      let p = r.parentId;
      while (p) {
        n++;
        p = byId.get(p)?.parentId ?? null;
      }
      return n;
    };
    const hiddenByCollapse = (r: RequirementView) => {
      let p = r.parentId;
      while (p) {
        if (collapsed.has(p)) return true;
        p = byId.get(p)?.parentId ?? null;
      }
      return false;
    };
    const match = (r: RequirementView) =>
      r.assessable &&
      (!dq || `${r.refId} ${r.title}`.toLowerCase().includes(dq.toLowerCase())) &&
      (!status || r.status === status) &&
      (!depth || String(r.depth) === depth) &&
      (!tag || r.tags.includes(tag));
    return all
      .filter((r) => (filtering ? match(r) : !hiddenByCollapse(r)))
      .map((r) => ({ r, level: filtering ? 0 : level(r) }));
  }, [reqs.data, dq, status, depth, tag, collapsed, filtering]);
  // Marking what most requirements are would mark every row; only the depth that stands out gets a badge.
  const usualDepth = useMemo(() => {
    const n = [0, 0, 0, 0];
    for (const r of reqs.data ?? []) if (r.assessable) n[r.depth]!++;
    return n.indexOf(Math.max(...n));
  }, [reqs.data]);
  const { pageRows, pager } = usePaged(visible, `${frameworkId}|${dq}|${status}|${depth}|${tag}`);

  const toggle = (id: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div>
      <PageHeader
        title={t("requirements.title")}
        subtitle={t("requirements.subtitle")}
        actions={
          can("requirements.approve") && <Button onClick={() => setBulk(true)}>{t("bulk.open")}</Button>
        }
      />
      <div className="mb-3 flex flex-wrap gap-2">
        <Select
          aria-label={t("requirements.framework")}
          value={frameworkId}
          onChange={(e) => setFw(e.target.value)}
          options={enabled.map((f) => ({ value: f.id, label: f.name }))}
          className="w-auto max-w-56"
        />
        <Input
          aria-label={t("common.search")}
          placeholder={t("requirements.search")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="w-48 flex-1"
        />
        <Select
          aria-label={t("requirements.status")}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          placeholder={t("requirements.anyStatus")}
          options={["not_started", "in_progress", "implemented", "not_applicable"].map((s) => ({
            value: s,
            label: t(`status.${s}`),
          }))}
          className="w-auto max-w-56"
        />
        <Select
          aria-label={t("requirements.depth")}
          value={depth}
          onChange={(e) => setDepth(e.target.value)}
          placeholder={t("requirements.anyDepth")}
          options={[0, 1, 2, 3].map((d) => ({ value: String(d), label: t(`depth.${d}`) }))}
          className="w-auto max-w-56"
        />
        <Select
          aria-label={t("requirements.tag")}
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          placeholder={t("requirements.anyTag")}
          options={tags.map((x) => ({ value: x, label: x }))}
          className="w-auto max-w-56"
        />
      </div>
      {reqs.isLoading || fws.isLoading ? (
        <Spinner />
      ) : (
        <Card padded={false}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="requirements-table">
              <thead className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-faint">
                <tr>
                  <th className="px-3 py-2">{t("requirements.requirement")}</th>
                  <th className="px-3 py-2">{t("requirements.depth")}</th>
                  <th className="px-3 py-2">{t("requirements.status")}</th>
                  <th className="hidden px-3 py-2 md:table-cell">{t("requirements.owner")}</th>
                  <th className="hidden px-3 py-2 md:table-cell">{t("requirements.links")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {pageRows.map(({ r, level }) =>
                  r.assessable ? (
                    <tr key={r.id} className={cx("hover:bg-subtle", !r.applicable && "opacity-60")}>
                      <td className="px-3 py-1.5" style={{ paddingLeft: `${0.75 + level * 1.1}rem` }}>
                        <Link href={`/requirements/${r.id}`} className="hover:underline">
                          <span className="mr-2 font-mono text-xs text-ink-muted">{r.refId}</span>
                          {r.title}
                        </Link>
                      </td>
                      <td className="px-3 py-1.5">
                        {r.depth === usualDepth ? (
                          <span className="text-xs text-ink-faint">{t(`depth.${r.depth}`)}</span>
                        ) : (
                          <DepthBadge depth={r.depth} />
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="hidden px-3 py-1.5 text-xs md:table-cell">
                        {r.ownerId ? <UserName id={r.ownerId} /> : <span className="text-ink-faint">—</span>}
                        {r.nextReviewAt && isOverdue(r.nextReviewAt) && (
                          <Badge tone="red">{t("requirements.reviewDue")}</Badge>
                        )}
                      </td>
                      <td className="hidden px-3 py-1.5 text-xs tabular-nums text-ink-muted md:table-cell">
                        {r.linkCount || ""}
                      </td>
                    </tr>
                  ) : (
                    <tr key={r.id} className="bg-subtle/60">
                      <td
                        colSpan={5}
                        className="px-3 py-1.5"
                        style={{ paddingLeft: `${0.75 + level * 1.1}rem` }}
                      >
                        <button
                          onClick={() => toggle(r.id)}
                          aria-expanded={!collapsed.has(r.id)}
                          className="flex w-full items-center gap-2 text-left text-xs font-semibold"
                        >
                          <span aria-hidden>{collapsed.has(r.id) ? "▸" : "▾"}</span>
                          <span className="font-mono text-ink-muted">{r.refId}</span>
                          <span className="flex-1">{r.title}</span>
                          {r.progress && (
                            <Progress
                              value={r.progress.implemented}
                              total={r.progress.total}
                              className="w-40"
                            />
                          )}
                        </button>
                      </td>
                    </tr>
                  ),
                )}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-sm text-ink-faint">
                      {t("common.noResults")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {pager}
        </Card>
      )}
      <BulkDepthEditor
        open={bulk}
        onClose={() => setBulk(false)}
        frameworkId={frameworkId}
        requirements={reqs.data ?? []}
        tags={tags}
      />
    </div>
  );
}

interface Plan {
  changes: { id: string; refId: string; title: string; from: number; to: number; hasLinks: boolean }[];
  keptExplicit: number;
  clausesProtected: number;
  reductionsWithEvidence: number;
}

function BulkDepthEditor({
  open,
  onClose,
  frameworkId,
  requirements,
  tags,
}: {
  open: boolean;
  onClose: () => void;
  frameworkId: string;
  requirements: RequirementView[];
  tags: string[];
}) {
  const { t } = useTranslation();
  const [scope, setScope] = useState<"framework" | "node" | "tag">("tag");
  const [nodeId, setNodeId] = useState("");
  const [tag, setTag] = useState(tags.find((x) => x.startsWith("type:")) ?? "");
  const [depth, setDepth] = useState(2);
  const [justification, setJustification] = useState("");
  const [override, setOverride] = useState(false);
  const sections = requirements.filter((r) => !r.assessable);
  const input = {
    frameworkId,
    depth,
    overrideExplicit: override,
    justification: justification || undefined,
    ...(scope === "node" ? { nodeId: nodeId || sections[0]?.id } : {}),
    ...(scope === "tag" ? { tag: tag || tags[0] } : {}),
  };
  const preview = useOp<Plan>("depth.bulkPreview", input, { enabled: open });
  const apply = useMutateOp("depth.bulkApply", { onSuccess: onClose });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("bulk.title")}
      wide
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button
            variant="primary"
            disabled={
              !preview.data?.changes.length || (depth === 0 && !justification.trim()) || apply.isPending
            }
            onClick={() => apply.mutate(input)}
          >
            {t("bulk.apply", { count: preview.data?.changes.length ?? 0 })}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("bulk.scope")} htmlFor="bk-scope">
          <Select
            id="bk-scope"
            value={scope}
            onChange={(e) => setScope(e.target.value as typeof scope)}
            options={[
              { value: "tag", label: t("bulk.byTag") },
              { value: "node", label: t("bulk.bySection") },
              { value: "framework", label: t("bulk.byFramework") },
            ]}
          />
        </Field>
        {scope === "tag" && (
          <Field label={t("requirements.tag")} htmlFor="bk-tag">
            <Select
              id="bk-tag"
              value={tag || tags[0]}
              onChange={(e) => setTag(e.target.value)}
              options={tags.map((x) => ({ value: x, label: x }))}
            />
          </Field>
        )}
        {scope === "node" && (
          <Field label={t("bulk.section")} htmlFor="bk-node">
            <Select
              id="bk-node"
              value={nodeId || sections[0]?.id}
              onChange={(e) => setNodeId(e.target.value)}
              options={sections.map((s) => ({ value: s.id, label: `${s.refId} ${s.title}` }))}
            />
          </Field>
        )}
        <Field label={t("requirements.depth")} htmlFor="bk-depth">
          <Select
            id="bk-depth"
            value={String(depth)}
            onChange={(e) => setDepth(Number(e.target.value))}
            options={[0, 1, 2, 3].map((d) => ({ value: String(d), label: t(`depth.${d}`) }))}
          />
        </Field>
      </div>
      <p className="mt-2 text-xs text-ink-muted">{t(`depthHelp.${depth}`)}</p>
      {depth === 0 && (
        <div className="mt-3">
          <Field
            label={t("requirements.exclusionReason")}
            help={t("bulk.justificationHelp")}
            htmlFor="bk-just"
          >
            <Textarea
              id="bk-just"
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              rows={2}
            />
          </Field>
        </div>
      )}
      {depth > 0 && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={override}
            onChange={(e) => setOverride(e.target.checked)}
            className="accent-accent-600"
          />
          {t("bulk.override")}
        </label>
      )}
      <div className="mt-4">
        <h3 className="mb-1 text-sm font-semibold">{t("bulk.impact")}</h3>
        {preview.isLoading ? (
          <Spinner />
        ) : (
          preview.data && (
            <>
              <div className="mb-2 flex flex-wrap gap-2 text-xs">
                <Badge tone="blue">{t("bulk.changes", { count: preview.data.changes.length })}</Badge>
                {preview.data.keptExplicit > 0 && (
                  <Badge>{t("bulk.kept", { count: preview.data.keptExplicit })}</Badge>
                )}
                {preview.data.clausesProtected > 0 && (
                  <Badge tone="violet">{t("bulk.protected", { count: preview.data.clausesProtected })}</Badge>
                )}
                {preview.data.reductionsWithEvidence > 0 && (
                  <Badge tone="amber">
                    {t("bulk.evidenceWarning", { count: preview.data.reductionsWithEvidence })}
                  </Badge>
                )}
              </div>
              <ul className="max-h-64 divide-y divide-line overflow-auto rounded border border-line text-sm">
                {preview.data.changes.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 px-2 py-1">
                    <span className="w-16 font-mono text-xs text-ink-muted">{c.refId}</span>
                    <span className="flex-1 truncate">{c.title}</span>
                    <DepthBadge depth={c.from} /> → <DepthBadge depth={c.to} />
                    {c.hasLinks && c.to < c.from && <span title={t("bulk.hasEvidence")}>⚠</span>}
                  </li>
                ))}
              </ul>
            </>
          )
        )}
      </div>
      <ErrorBox error={apply.error} />
    </Modal>
  );
}

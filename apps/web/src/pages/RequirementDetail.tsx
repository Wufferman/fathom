import { useEffect, useState, type ComponentType } from "react";
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Card,
  DepthBadge,
  ErrorBox,
  Field,
  History,
  Input,
  LinksPanel,
  Modal,
  PageHeader,
  Select,
  Spinner,
  StatusBadge,
  Textarea,
  UserName,
  UserSelect,
  cx,
  formatDate,
  useApi,
  useCan,
  useEnabled,
  useMutateOp,
  useOp,
} from "@fathom/ui";
import { ApiError, type RequirementView, type StateRow } from "@fathom/core";
import { useQueryClient } from "@tanstack/react-query";
import { MODULE_UIS } from "../modules";

interface Detail extends RequirementView {
  guidance: string | null;
  userText: string | null;
  state: StateRow;
  framework: { id: string; name: string; urn: string; copyright: string | null };
  path: RequirementView[];
  children: RequirementView[];
  mapped: { id: string; refId: string; title: string; relationship: string; frameworkId: string }[];
}

export function RequirementDetail({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const can = useCan();
  const enabled = useEnabled();
  const api = useApi();
  const qc = useQueryClient();
  const d = useOp<Detail>("requirements.get", { id });
  const update = useMutateOp("requirements.updateState");
  const approve = useMutateOp("requirements.approve");
  const [excluding, setExcluding] = useState(false);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => setDraft({}), [id]);
  if (d.isLoading) return <Spinner />;
  if (!d.data) return <ErrorBox error={d.error} />;
  const r = d.data;
  const s = r.state;
  const writable = can("requirements.write");
  const val = <T,>(k: string, fallback: T): T => (k in draft ? (draft[k] as T) : fallback);
  const dirty = Object.keys(draft).length > 0;

  const setDepth = async (depth: number | null, extra: Record<string, unknown> = {}) => {
    setErr(null);
    try {
      await api.call("requirements.updateState", { id, depth, ...extra });
    } catch (e) {
      if (e instanceof ApiError && e.code === "confirm_required") {
        const det = e.details as { links: number };
        if (!confirm(t("requirement.confirmReduce", { count: det.links }))) return;
        await api
          .call("requirements.updateState", { id, depth, ...extra, confirmDepthReduction: true })
          .catch(setErr);
      } else setErr(e);
    }
    await qc.invalidateQueries();
  };

  const panels = MODULE_UIS.filter((u) => enabled(u.moduleId)).flatMap((u) => u.requirementPanels ?? []);
  return (
    <div>
      <PageHeader
        crumbs={
          <>
            <Link href={`/requirements?fw=${r.frameworkId}`} className="hover:underline">
              {r.framework.name}
            </Link>
            {r.path.map((p) => (
              <span key={p.id}> / {p.refId}</span>
            ))}
          </>
        }
        title={
          <>
            <span className="mr-2 font-mono text-ink-muted">{r.refId}</span>
            {r.title}
          </>
        }
        actions={
          <>
            {r.kind === "clause" && <Badge tone="violet">{t("requirements.mandatory")}</Badge>}
            <StatusBadge status={r.status} />
          </>
        }
      />
      <ErrorBox error={err ?? update.error} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {r.assessable && (
            <Card title={t("requirement.depth")}>
              <div
                role="radiogroup"
                aria-label={t("requirement.depth")}
                className="grid gap-2 sm:grid-cols-4"
              >
                {[0, 1, 2, 3].map((dp) => {
                  const disabled = !can("requirements.write") || (dp === 0 && r.kind === "clause");
                  return (
                    <button
                      key={dp}
                      role="radio"
                      aria-checked={r.depth === dp}
                      disabled={disabled}
                      title={dp === 0 && r.kind === "clause" ? t("requirements.mandatoryHint") : undefined}
                      onClick={() => (dp === 0 ? setExcluding(true) : void setDepth(dp))}
                      className={cx(
                        "rounded-md border p-2 text-left transition disabled:cursor-not-allowed disabled:opacity-40",
                        r.depth === dp
                          ? "border-accent-600 bg-accent-50 ring-1 ring-accent-600 dark:bg-accent-800/20"
                          : "border-line hover:bg-subtle",
                      )}
                    >
                      <div className="text-sm font-medium">{t(`depth.${dp}`)}</div>
                      <div className="text-xs text-ink-muted">{t(`depthHelp.${dp}`)}</div>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-ink-faint">
                {t(`depthSource.${r.depthSource}`)}
                {r.explicitDepth !== null && writable && (
                  <>
                    {" "}
                    ·{" "}
                    <button className="underline" onClick={() => void setDepth(null)}>
                      {t("requirement.useRule")}
                    </button>
                  </>
                )}
              </p>
              {!r.applicable && s.exclusion_reason && (
                <p className="mt-2 rounded bg-subtle p-2 text-sm">
                  <strong>{t("requirements.exclusionReason")}:</strong> {s.exclusion_reason}
                </p>
              )}
            </Card>
          )}

          {r.assessable && r.applicable && (
            <Card
              title={t("requirement.implementation")}
              actions={
                dirty &&
                writable && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => update.mutate({ id, ...draft }, { onSuccess: () => setDraft({}) })}
                  >
                    {t("common.save")}
                  </Button>
                )
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("requirements.status")} htmlFor="st">
                  <Select
                    id="st"
                    disabled={!writable}
                    value={val("status", s.status)}
                    onChange={(e) => setDraft({ ...draft, status: e.target.value })}
                    options={["not_started", "in_progress", "implemented"].map((x) => ({
                      value: x,
                      label: t(`status.${x}`),
                    }))}
                  />
                </Field>
                <Field label={t("requirements.owner")} htmlFor="ow">
                  <UserSelect
                    id="ow"
                    disabled={!writable}
                    value={val("ownerId", s.owner_id)}
                    onChange={(v) => setDraft({ ...draft, ownerId: v })}
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field label={t("requirement.note")} htmlFor="nt">
                    <Textarea
                      id="nt"
                      disabled={!writable}
                      rows={3}
                      value={val("implementationNote", s.implementation_note ?? "")}
                      onChange={(e) => setDraft({ ...draft, implementationNote: e.target.value })}
                    />
                  </Field>
                </div>
                {r.depth >= 2 && (
                  <>
                    <div className="sm:col-span-2">
                      <Field
                        label={t("requirement.inclusionReason")}
                        help={t("requirement.inclusionHelp")}
                        htmlFor="ir"
                      >
                        <Input
                          id="ir"
                          disabled={!writable}
                          value={val("inclusionReason", s.inclusion_reason ?? "")}
                          onChange={(e) => setDraft({ ...draft, inclusionReason: e.target.value })}
                        />
                      </Field>
                    </div>
                    <Field label={t("requirement.reviewCycle")} htmlFor="rc">
                      <Select
                        id="rc"
                        disabled={!writable}
                        value={String(val("reviewCycleMonths", s.review_cycle_months ?? ""))}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            reviewCycleMonths: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        placeholder="—"
                        options={[3, 6, 12, 24, 36].map((m) => ({
                          value: String(m),
                          label: t("requirement.months", { count: m }),
                        }))}
                      />
                    </Field>
                    <Field label={t("requirement.nextReview")} htmlFor="nr">
                      <Input
                        id="nr"
                        type="date"
                        disabled={!writable}
                        value={String(val("nextReviewAt", s.next_review_at ?? "")).slice(0, 10)}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            nextReviewAt: e.target.value ? new Date(e.target.value).toISOString() : null,
                          })
                        }
                      />
                    </Field>
                  </>
                )}
                {r.depth >= 3 && (
                  <Field label={t("requirement.maturity")} htmlFor="mt" help={t("requirement.maturityHelp")}>
                    <Select
                      id="mt"
                      disabled={!writable}
                      value={String(val("maturity", s.maturity ?? ""))}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          maturity: e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                      placeholder="—"
                      options={[0, 1, 2, 3, 4, 5].map((m) => ({
                        value: String(m),
                        label: `${m} – ${t(`maturity.${m}`)}`,
                      }))}
                    />
                  </Field>
                )}
              </div>
              {r.depth >= 3 && (
                <div className="mt-4 flex items-center gap-3 rounded-md bg-subtle p-3 text-sm">
                  {s.approved_at ? (
                    <span>
                      ✓ {t("requirement.approvedBy")} <UserName id={s.approved_by} /> ·{" "}
                      {formatDate(s.approved_at, i18n.language)}
                    </span>
                  ) : (
                    <span className="text-ink-muted">{t("requirement.notApproved")}</span>
                  )}
                  <span className="flex-1" />
                  {can("requirements.approve") && (
                    <Button size="sm" onClick={() => approve.mutate({ id })}>
                      {s.approved_at ? t("requirement.reapprove") : t("requirement.approve")}
                    </Button>
                  )}
                </div>
              )}
            </Card>
          )}

          {r.assessable && r.applicable && r.depth >= 2 && (
            <Card>
              <LinksPanel
                type="requirement"
                id={id}
                allow={["document", "task"]}
                title={t("requirement.documentsTasks")}
                relation="evidence"
              />
            </Card>
          )}
          {r.assessable &&
            r.applicable &&
            panels
              .filter(
                (p) =>
                  r.depth >= p.minDepth &&
                  (!p.appliesTo ||
                    p.appliesTo({ refId: r.refId, frameworkUrn: r.framework.urn, tags: r.tags })),
              )
              .map((p) => {
                const C = p.component as ComponentType<{ requirementId: string; depth: number }>;
                return (
                  <Card key={p.id}>
                    <C requirementId={id} depth={r.depth} />
                  </Card>
                );
              })}
          {r.depth === 1 && r.applicable && (
            <p className="text-xs text-ink-faint">{t("requirement.moreAtManage")}</p>
          )}

          {r.children.length > 0 && (
            <Card title={t("requirement.children")}>
              <ul className="divide-y divide-line text-sm">
                {r.children.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 py-1.5">
                    <Link href={`/requirements/${c.id}`} className="flex-1 hover:underline">
                      <span className="mr-2 font-mono text-xs text-ink-muted">{c.refId}</span>
                      {c.title}
                    </Link>
                    {c.assessable && (
                      <>
                        <DepthBadge depth={c.depth} />
                        <StatusBadge status={c.status} />
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
        <div className="space-y-4">
          <ExplainPanel r={r} />
          {r.mapped.length > 0 && (
            <Card title={t("requirement.mapped")}>
              <ul className="space-y-1 text-sm">
                {r.mapped.map((m) => (
                  <li key={m.id}>
                    <Link href={`/requirements/${m.id}`} className="hover:underline">
                      <span className="font-mono text-xs text-ink-muted">{m.refId}</span> {m.title}
                    </Link>{" "}
                    <Badge>{t(`relationship.${m.relationship}`, { defaultValue: m.relationship })}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title={t("history.title")}>
            <History type="requirement" id={id} />
          </Card>
        </div>
      </div>
      <ExcludeDialog
        open={excluding}
        onClose={() => setExcluding(false)}
        onConfirm={async (reason) => {
          setExcluding(false);
          await setDepth(0, { exclusionReason: reason });
        }}
      />
    </div>
  );
}

function ExplainPanel({ r }: { r: Detail }) {
  const { t } = useTranslation();
  const can = useCan();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(r.userText ?? "");
  const save = useMutateOp("requirements.setUserText", { onSuccess: () => setEditing(false) });
  return (
    <Card title={t("explain.title")}>
      {r.guidance ? (
        <p className="mb-3 text-sm text-ink-muted">{r.guidance}</p>
      ) : (
        <p className="mb-3 text-xs text-ink-faint">{t("explain.noGuidance")}</p>
      )}
      <h4 className="text-xs font-semibold text-ink-muted">{t("explain.yourText")}</h4>
      {editing ? (
        <div className="mt-1 space-y-2">
          <Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} />
          <p className="text-xs text-ink-faint">{t("explain.licenseNote")}</p>
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={() => setEditing(false)}>
              {t("common.cancel")}
            </Button>
            <Button size="sm" variant="primary" onClick={() => save.mutate({ id: r.id, text: text || null })}>
              {t("common.save")}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {r.userText ? (
            <p className="mt-1 whitespace-pre-wrap text-sm">{r.userText}</p>
          ) : (
            <p className="mt-1 text-xs text-ink-faint">{t("explain.noText")}</p>
          )}
          {can("requirements.write") && (
            <button
              className="mt-2 text-xs text-accent-700 hover:underline dark:text-accent-300"
              onClick={() => setEditing(true)}
            >
              {r.userText ? t("common.edit") : t("explain.addText")}
            </button>
          )}
        </>
      )}
      {r.framework.copyright && (
        <p className="mt-3 border-t border-line pt-2 text-[11px] text-ink-faint">{r.framework.copyright}</p>
      )}
    </Card>
  );
}

function ExcludeDialog({
  open,
  onClose,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState("");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("requirement.excludeTitle")}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" disabled={!reason.trim()} onClick={() => onConfirm(reason.trim())}>
            {t("requirement.exclude")}
          </Button>
        </>
      }
    >
      <Field label={t("requirements.exclusionReason")} help={t("requirement.excludeHelp")}>
        <Textarea autoFocus rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Modal>
  );
}

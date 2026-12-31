import { useState } from "react";
import { Link } from "./router.js";
import { useTranslation } from "react-i18next";
import { useCan, useMutateOp, useOp, useUsers } from "./api.js";
import { Badge, Button, ErrorBox, Input, Modal, Select, Spinner, type Tone } from "./components.js";

export const DEPTH_TONES: Tone[] = ["neutral", "blue", "violet", "amber"];

export function DepthBadge({ depth }: { depth: number }) {
  const { t } = useTranslation();
  return <Badge tone={DEPTH_TONES[depth] ?? "neutral"}>{t(`depth.${depth}`)}</Badge>;
}

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const { t } = useTranslation();
  if (!status) return <span className="text-ink-faint">—</span>;
  const tone: Tone =
    /^(implemented|approved|operating|effective|closed|verified|pass|achieved|resolved|done|released|completed|passed|minutes_approved|fixed|not_affected)$/.test(
      status,
    )
      ? "green"
      : /^(in_progress|in_review|treating|planned|on_track|action_planned|effectiveness_check|investigating|contained|partial|partially_effective|addressed|held|reported|open|new|triage|mitigating)$/.test(
            status,
          )
        ? "amber"
        : /^(fail|ineffective|rejected|missed|at_risk|critical|major_nc|high)$/.test(status)
          ? "red"
          : "neutral";
  return <Badge tone={tone}>{t(`status.${status}`, { defaultValue: status.replace(/_/g, " ") })}</Badge>;
}

export function UserName({ id }: { id: string | null | undefined }) {
  const users = useUsers().data;
  if (!id) return <span className="text-ink-faint">—</span>;
  return <>{users?.find((u) => u.id === id)?.displayName ?? "…"}</>;
}

export function UserSelect({
  value,
  onChange,
  id,
  disabled,
}: {
  value: string | null | undefined;
  onChange: (v: string | null) => void;
  id?: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const users = useUsers().data ?? [];
  return (
    <Select
      id={id}
      disabled={disabled}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
      placeholder={t("common.unassigned")}
      options={users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.displayName }))}
    />
  );
}

export interface ResolvedLink {
  linkId: string;
  type: string;
  typeLabel: string;
  id: string;
  title: string;
  href: string;
  relation: string;
  direction: "out" | "in";
}

/** Generic link panel: shows linked entities of the given types and lets the user add/remove links. */
export function LinksPanel({
  type,
  id,
  allow,
  title,
  emptyText,
  relation = "relates",
  writePerm = "requirements.write",
}: {
  type: string;
  id: string;
  allow?: string[];
  title?: string;
  emptyText?: string;
  relation?: string;
  writePerm?: string;
}) {
  const { t } = useTranslation();
  const can = useCan();
  const links = useOp<ResolvedLink[]>("links.list", { type, id });
  const del = useMutateOp("links.delete");
  const [open, setOpen] = useState(false);
  const shown = (links.data ?? []).filter((l) => !allow || allow.includes(l.type));
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold">{title ?? t("links.title")}</h3>
        {can(writePerm) && (
          <Button size="sm" onClick={() => setOpen(true)}>
            + {t("links.add")}
          </Button>
        )}
      </div>
      {links.isLoading ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <p className="text-sm text-ink-faint">{emptyText ?? t("links.none")}</p>
      ) : (
        <ul className="divide-y divide-line rounded-md border border-line">
          {shown.map((l) => (
            <li key={l.linkId} className="flex items-center gap-2 px-3 py-1.5 text-sm">
              <Badge>{t(`entity.${l.type}`, { defaultValue: l.typeLabel })}</Badge>
              <Link
                href={l.href}
                className="min-w-0 flex-1 truncate text-accent-700 hover:underline dark:text-accent-300"
              >
                {l.title}
              </Link>
              {can(writePerm) && (
                <button
                  aria-label={t("links.remove")}
                  className="text-ink-faint hover:text-red-600"
                  onClick={() => del.mutate({ id: l.linkId })}
                >
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <LinkPicker
        open={open}
        onClose={() => setOpen(false)}
        fromType={type}
        fromId={id}
        allow={allow}
        relation={relation}
      />
    </div>
  );
}

export function LinkPicker({
  open,
  onClose,
  fromType,
  fromId,
  allow,
  relation,
}: {
  open: boolean;
  onClose: () => void;
  fromType: string;
  fromId: string;
  allow?: string[];
  relation: string;
}) {
  const { t } = useTranslation();
  const types = useOp<{ type: string; label: string }[]>("links.types", {}, { enabled: open });
  const available = (types.data ?? []).filter(
    (x) => (!allow || allow.includes(x.type)) && x.type !== fromType,
  );
  const [type, setType] = useState<string>("");
  const [q, setQ] = useState("");
  const effective = type || available[0]?.type || "";
  const results = useOp<{ id: string; title: string }[]>(
    "links.search",
    { type: effective, q },
    { enabled: open && !!effective },
  );
  const create = useMutateOp("links.create", { onSuccess: onClose });
  return (
    <Modal open={open} onClose={onClose} title={t("links.add")}>
      <div className="space-y-3">
        <div className="flex gap-2">
          <Select
            aria-label={t("links.type")}
            value={effective}
            onChange={(e) => setType(e.target.value)}
            options={available.map((a) => ({
              value: a.type,
              label: t(`entity.${a.type}`, { defaultValue: a.label }),
            }))}
            className="w-48"
          />
          <Input
            aria-label={t("common.search")}
            placeholder={t("common.search")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
          />
        </div>
        <ErrorBox error={create.error} />
        <ul className="max-h-80 divide-y divide-line overflow-auto rounded-md border border-line">
          {(results.data ?? []).map((r) => (
            <li key={r.id}>
              <button
                className="w-full px-3 py-2 text-left text-sm hover:bg-subtle"
                onClick={() => create.mutate({ fromType, fromId, toType: effective, toId: r.id, relation })}
              >
                {r.title}
              </button>
            </li>
          ))}
          {results.data?.length === 0 && (
            <li className="px-3 py-2 text-sm text-ink-faint">{t("common.noResults")}</li>
          )}
        </ul>
      </div>
    </Modal>
  );
}

export function History({ type, id }: { type: string; id: string }) {
  const { t, i18n } = useTranslation();
  const h = useOp<
    {
      id: string;
      seq: number;
      at: string;
      action: string;
      actorName: string;
      diff: Record<string, unknown> | null;
    }[]
  >("auditLog.history", { entityType: type, entityId: id });
  if (!h.data?.length) return <p className="text-sm text-ink-faint">{t("history.none")}</p>;
  return (
    <ol className="space-y-2 text-xs">
      {h.data.map((e) => (
        <li key={e.id} className="border-l-2 border-line pl-2">
          <div className="text-ink-muted">
            {new Date(e.at).toLocaleString(i18n.language)} · {e.actorName} · <code>{e.action}</code>
          </div>
          {e.diff && typeof e.diff === "object" && (
            <div className="text-ink-faint">
              {Object.entries(e.diff)
                .slice(0, 5)
                .map(([k, v]) => (
                  <div key={k}>
                    {k}:{" "}
                    {isChange(v) ? (
                      <>
                        {fmt(v.from)} → {fmt(v.to)}
                      </>
                    ) : (
                      fmt(v)
                    )}
                  </div>
                ))}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

const isChange = (v: unknown): v is { from: unknown; to: unknown } =>
  !!v && typeof v === "object" && "from" in v && "to" in v;

const fmt = (v: unknown) => {
  if (v === null || v === undefined || v === "") return "∅";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return s.length > 40 ? s.slice(0, 40) + "…" : s;
};

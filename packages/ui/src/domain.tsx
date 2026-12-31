import { useState } from "react";
import { Link } from "./router.js";
import { useTranslation } from "react-i18next";
import { useCan, useMutateOp, useOp, useUsers } from "./api.js";
import {
  Badge,
  Button,
  ErrorBox,
  Input,
  Modal,
  Select,
  Spinner,
  formatDate,
  type Tone,
} from "./components.js";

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

interface HistoryEntry {
  id: string;
  at: string;
  action: string;
  actorName: string;
  diff: Record<string, unknown> | null;
  /** Titles of the records its values name by id. */
  names: Record<string, string>;
}

/** What happened to a record, in sentences. The full detail stays in the audit log. */
export function History({ type, id }: { type: string; id: string }) {
  const { t, i18n } = useTranslation();
  const h = useOp<HistoryEntry[]>("auditLog.history", { entityType: type, entityId: id });
  const [all, setAll] = useState(false);
  if (!h.data?.length) return <p className="text-sm text-ink-faint">{t("history.none")}</p>;

  const words = (s: string) => s.replace(/_(id|at)$/, "").replace(/[._]/g, " ");
  const field = (k: string) =>
    t(`field.${type}.${k}`, { defaultValue: t(`field.${k}`, { defaultValue: words(k) }) }).toLowerCase();
  /** A value as people know it; undefined when it is too long or too technical to quote. */
  const value = (k: string, v: unknown, names: Record<string, string>): string | undefined => {
    if (typeof v === "boolean") return t(v ? "common.yes" : "common.no");
    if (typeof v === "object") return undefined;
    const s = String(v);
    if (names[s]) return `“${names[s]}”`;
    if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(s)) return undefined;
    if (/^\d{4}-\d\d-\d\dT/.test(s)) return formatDate(s, i18n.language);
    if (k === "depth") return t(`depth.${s}`, { defaultValue: s });
    if (s.length > 40) return undefined;
    return t(`status.${s}`, { defaultValue: t(`enum.${s}`, { defaultValue: s }) });
  };
  const none = (v: unknown) => v === null || v === undefined || v === "";
  const change = (k: string, v: { from: unknown; to: unknown }, names: Record<string, string>) => {
    if (none(v.to)) return t("history.cleared", { field: field(k) });
    const to = value(k, v.to, names);
    if (!to) return t("history.rewrote", { field: field(k) });
    const from = none(v.from) ? undefined : value(k, v.from, names);
    return from
      ? t("history.changed", { field: field(k), from, to })
      : t("history.set", { field: field(k), to });
  };
  const sentences = (e: HistoryEntry): string[] => {
    const verb = e.action.split(".").pop()!;
    if (e.action.startsWith("link.")) {
      const [kind = "", target = ""] = String(e.diff?.to ?? "").split(":");
      const what = t(`entity.${kind}`, { defaultValue: words(kind) }).toLowerCase();
      return [
        t(verb === "create" ? "history.linked" : "history.unlinked", {
          what: e.names[target] ? `${what} “${e.names[target]}”` : what,
        }),
      ];
    }
    if (verb === "create") return [t("history.created")];
    const changes = Object.entries(e.diff ?? {}).flatMap(([k, v]) =>
      isChange(v) ? [change(k, v, e.names)] : [],
    );
    if (changes.length) return changes;
    return [t(`history.did.${verb}`, { defaultValue: words(e.action) })];
  };
  const entries = all ? h.data : h.data.slice(0, 5);
  return (
    <>
      <ol className="space-y-3 text-sm">
        {entries.map((e) => (
          <li key={e.id} className="border-l-2 border-line pl-2">
            <span className="font-medium">{e.actorName}</span>{" "}
            {sentences(e).length === 1 ? (
              sentences(e)[0]
            ) : (
              <ul className="list-disc pl-4">
                {sentences(e)
                  .slice(0, 4)
                  .map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                {sentences(e).length > 4 && <li>{t("history.more", { count: sentences(e).length - 4 })}</li>}
              </ul>
            )}
            <time
              dateTime={e.at}
              title={new Date(e.at).toLocaleString(i18n.language)}
              className="block text-xs text-ink-faint"
            >
              {formatDate(e.at, i18n.language)}
            </time>
          </li>
        ))}
      </ol>
      {h.data.length > 5 && (
        <button
          className="mt-2 text-xs text-accent-700 hover:underline dark:text-accent-300"
          onClick={() => setAll(!all)}
        >
          {all ? t("common.showLess") : t("common.showAll", { count: h.data.length })}
        </button>
      )}
    </>
  );
}

const isChange = (v: unknown): v is { from: unknown; to: unknown } =>
  !!v && typeof v === "object" && ("from" in v || "to" in v);

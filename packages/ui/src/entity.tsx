import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "./router.js";
import { useTranslation } from "react-i18next";
import type { EntityDef, FieldDef } from "@fathom/core";
import { atLeast, useCan, useMe, useMutateOp, useOp } from "./api.js";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Menu,
  MenuItem,
  Modal,
  PageHeader,
  Select,
  Spinner,
  Table,
  Textarea,
  formatDate,
  isOverdue,
} from "./components.js";
import { History, LinksPanel, StatusBadge, UserName, UserSelect } from "./domain.js";
import { usePaged } from "./paging.js";

type Row = Record<string, unknown> & { id: string };

function RefTitle({ type, id }: { type: string; id: unknown }) {
  const r = useOp<{ id: string; title: string }[]>(
    "links.search",
    { type },
    { staleTime: 30_000, enabled: !!id },
  );
  if (!id) return <span className="text-ink-faint">—</span>;
  const hit = r.data?.find((x) => x.id === id);
  return <>{hit?.title ?? "…"}</>;
}

export function FieldValue({
  f,
  value,
}: {
  f: FieldDef | { type: string; name: string; ref?: string };
  value: unknown;
}) {
  const { t, i18n } = useTranslation();
  if (value === null || value === undefined || value === "") return <span className="text-ink-faint">—</span>;
  switch (f.type) {
    case "user":
      return <UserName id={String(value)} />;
    case "ref":
      return <RefTitle type={f.ref!} id={value} />;
    case "date":
    case "timestamp":
      return (
        <span
          className={
            f.name.startsWith("next_") || f.name.endsWith("expires_at")
              ? isOverdue(value)
                ? "font-medium text-red-600"
                : ""
              : ""
          }
        >
          {formatDate(value, i18n.language)}
        </span>
      );
    case "bool":
      return <>{value ? t("common.yes") : t("common.no")}</>;
    case "enum":
      return /status|result|effectiveness|severity|finding_type/.test(f.name) ? (
        <StatusBadge status={String(value)} />
      ) : (
        <>{t(`enum.${String(value)}`, { defaultValue: String(value).replace(/_/g, " ") })}</>
      );
    case "tags":
      return (
        <>
          {(value as string[]).map((x) => (
            <Badge key={x}>{x}</Badge>
          ))}
        </>
      );
    case "longtext":
      return <p className="whitespace-pre-wrap">{String(value)}</p>;
    default:
      return <>{String(value)}</>;
  }
}

function RefSelect({
  type,
  value,
  onChange,
  id,
}: {
  type: string;
  value: unknown;
  onChange: (v: string | null) => void;
  id: string;
}) {
  const { t } = useTranslation();
  const r = useOp<{ id: string; title: string }[]>("links.search", { type }, { staleTime: 30_000 });
  return (
    <Select
      id={id}
      value={String(value ?? "")}
      onChange={(e) => onChange(e.target.value || null)}
      placeholder={t("common.none")}
      options={(r.data ?? []).map((x) => ({ value: x.id, label: x.title }))}
    />
  );
}

export function FieldInput({
  f,
  value,
  onChange,
}: {
  f: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const { t } = useTranslation();
  const id = `f-${f.name}`;
  switch (f.type) {
    case "longtext":
      return <Textarea id={id} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
    case "number":
      return (
        <Input
          id={id}
          type="number"
          min={f.min}
          max={f.max}
          value={value === null || value === undefined ? "" : String(value)}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        />
      );
    case "date":
      return (
        <Input
          id={id}
          type="date"
          value={value ? String(value).slice(0, 10) : ""}
          onChange={(e) =>
            onChange(e.target.value ? new Date(e.target.value + "T00:00:00.000Z").toISOString() : null)
          }
        />
      );
    case "bool":
      return (
        <label className="flex items-center gap-2 text-sm">
          <input
            id={id}
            type="checkbox"
            className="size-4 accent-accent-600"
            checked={!!value}
            onChange={(e) => onChange(e.target.checked)}
          />
          {t("common.yes")}
        </label>
      );
    case "enum":
      return (
        <Select
          id={id}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value || null)}
          placeholder={f.required ? undefined : "—"}
          options={(f.options ?? []).map((o) => ({
            value: o,
            label: t(`enum.${o}`, { defaultValue: t(`status.${o}`, { defaultValue: o.replace(/_/g, " ") }) }),
          }))}
        />
      );
    case "user":
      return <UserSelect id={id} value={value as string | null} onChange={onChange} />;
    case "ref":
      return <RefSelect id={id} type={f.ref!} value={value} onChange={onChange} />;
    default:
      return (
        <Input
          id={id}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          required={f.required}
        />
      );
  }
}

export function EntityForm({
  def,
  initial,
  onSaved,
  onCancel,
}: {
  def: EntityDef;
  initial?: Row;
  onSaved: (r: Row) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const me = useMe().data;
  const [showAll, setShowAll] = useState(false);
  const [data, setData] = useState<Record<string, unknown>>(() => {
    if (initial) return { ...initial };
    const d: Record<string, unknown> = {};
    for (const f of def.fields) if (f.default !== undefined) d[f.name] = f.default;
    return d;
  });
  const save = useMutateOp<Row>(initial ? `${def.type}.update` : `${def.type}.create`, {
    onSuccess: onSaved,
  });
  const visible = def.fields.filter(
    (f) =>
      showAll ||
      atLeast(me?.experienceMode, f.minExperience) ||
      (data[f.name] !== null && data[f.name] !== undefined && data[f.name] !== ""),
  );
  const hidden = def.fields.length - visible.length;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const payload: Record<string, unknown> = {};
        for (const f of def.fields) if (f.name in data) payload[f.name] = data[f.name];
        if (initial) payload.id = initial.id;
        save.mutate(payload);
      }}
      className="space-y-3"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {visible.map((f) => (
          <div key={f.name} className={f.type === "longtext" ? "sm:col-span-2" : ""}>
            <Field
              label={`${t(`field.${def.type}.${f.name}`, { defaultValue: f.label })}${f.required ? " *" : ""}`}
              htmlFor={`f-${f.name}`}
              help={f.help}
            >
              <FieldInput
                f={f}
                value={data[f.name]}
                onChange={(v) => setData((d) => ({ ...d, [f.name]: v }))}
              />
            </Field>
          </div>
        ))}
      </div>
      {hidden > 0 && (
        <button
          type="button"
          className="text-xs text-accent-700 hover:underline dark:text-accent-300"
          onClick={() => setShowAll(true)}
        >
          {t("common.showMoreFields", { count: hidden })}
        </button>
      )}
      <ErrorBox error={save.error} />
      <div className="flex justify-end gap-2">
        <Button type="button" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {t("common.save")}
        </Button>
      </div>
    </form>
  );
}

export function EntityListPage({
  def,
  actions,
  intro,
}: {
  def: EntityDef;
  actions?: ReactNode;
  intro?: ReactNode;
}) {
  const { t } = useTranslation();
  const can = useCan();
  const [, navigate] = useLocation();
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const rows = useOp<Row[]>(`${def.type}.list`, {});
  const cols = useMemo(
    () => [
      ...def.fields.filter((f) => f.list),
      ...(def.computedColumns ?? [])
        .filter((c) => c.list)
        .map(
          (c) =>
            ({
              name: c.name,
              label: c.label,
              type: c.type === "timestamp" ? "date" : c.type === "int" ? "number" : "text",
            }) as FieldDef,
        ),
    ],
    [def],
  );
  const dq = useDeferredValue(q).toLowerCase();
  const filtered = useMemo(
    () => (rows.data ?? []).filter((r) => !dq || JSON.stringify(r).toLowerCase().includes(dq)),
    [rows.data, dq],
  );
  const { pageRows, pager } = usePaged(filtered, dq);
  const label = (f: { name: string; label: string }) =>
    t(`field.${def.type}.${f.name}`, { defaultValue: f.label });
  return (
    <div>
      <PageHeader
        title={t(`entity.${def.type}_plural`, { defaultValue: def.labelPlural })}
        subtitle={
          intro ??
          (rows.data?.length
            ? t("common.inAll", { count: rows.data.length, matching: filtered.length })
            : undefined)
        }
        actions={
          <>
            {actions}
            <Input
              aria-label={t("common.search")}
              placeholder={t("common.search")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="w-48"
            />
            {can(`${def.area}.write`) && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                + {t("common.new")}
              </Button>
            )}
          </>
        }
      />
      {rows.isLoading ? (
        <Spinner />
      ) : rows.error ? (
        <ErrorBox error={rows.error} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={t("common.emptyTitle", {
            what: t(`entity.${def.type}_plural`, { defaultValue: def.labelPlural }),
          })}
          action={
            can(`${def.area}.write`) && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                + {t("common.new")}
              </Button>
            )
          }
        />
      ) : (
        <Card padded={false}>
          <Table head={cols.map(label)}>
            {pageRows.map((r) => (
              <tr
                key={r.id}
                className="cursor-pointer hover:bg-subtle"
                onClick={() => navigate(`${def.route}/${r.id}`)}
              >
                {cols.map((c, i) => (
                  <td key={c.name} className="px-3 py-2 align-top">
                    {i === 0 ? (
                      <Link
                        href={`${def.route}/${r.id}`}
                        className="font-medium text-ink hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <FieldValue f={c} value={r[c.name]} />
                      </Link>
                    ) : (
                      <FieldValue f={c} value={r[c.name]} />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </Table>
          {pager}
        </Card>
      )}
      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title={`${t("common.new")} ${t(`entity.${def.type}`, { defaultValue: def.label }).toLowerCase()}`}
        wide
      >
        <EntityForm
          def={def}
          onCancel={() => setCreating(false)}
          onSaved={(r) => {
            setCreating(false);
            navigate(`${def.route}/${r.id}`);
          }}
        />
      </Modal>
    </div>
  );
}

export function EntityDetailPage({
  def,
  id,
  summary,
  extra,
  linkTypes,
}: {
  def: EntityDef;
  id: string;
  /** The record in a sentence or two; its computed columns are then left out. */
  summary?: ReactNode;
  extra?: ReactNode;
  linkTypes?: string[];
}) {
  const { t } = useTranslation();
  const can = useCan();
  const [, navigate] = useLocation();
  const [editing, setEditing] = useState(false);
  const [showEmpty, setShowEmpty] = useState(false);
  const row = useOp<Row>(`${def.type}.get`, { id });
  const del = useMutateOp(`${def.type}.delete`, { onSuccess: () => navigate(def.route) });
  if (row.isLoading) return <Spinner />;
  if (row.error || !row.data) return <ErrorBox error={row.error ?? "Not found"} />;
  const r = row.data;
  const empty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);
  // The title is above, and a field nobody filled in says nothing.
  const fields = def.fields.filter((f) => f.name !== def.titleField);
  const shown = fields.filter((f) => showEmpty || !empty(r[f.name]));
  const hidden = fields.filter((f) => empty(r[f.name])).length;
  const computed = summary
    ? []
    : (def.computedColumns ?? []).filter((c) => c.type !== "json" && !empty(r[c.name]));
  return (
    <div>
      <PageHeader
        crumbs={
          <Link href={def.route} className="hover:underline">
            {t(`entity.${def.type}_plural`, { defaultValue: def.labelPlural })}
          </Link>
        }
        title={String(r[def.titleField] ?? def.label)}
        actions={
          can(`${def.area}.write`) && (
            <>
              <Button onClick={() => setEditing(true)}>{t("common.edit")}</Button>
              <Menu title={t("common.more")}>
                <MenuItem
                  className="text-red-600"
                  onClick={() => confirm(t("common.confirmDelete")) && del.mutate({ id })}
                >
                  {t("common.delete")}
                </MenuItem>
              </Menu>
            </>
          )
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          {summary}
          <Card>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {shown.map((f) => (
                <div key={f.name} className={f.type === "longtext" ? "sm:col-span-2" : ""}>
                  <dt className="text-xs text-ink-faint">
                    {t(`field.${def.type}.${f.name}`, { defaultValue: f.label })}
                  </dt>
                  <dd className="mt-0.5 text-sm">
                    <FieldValue f={f} value={r[f.name]} />
                  </dd>
                </div>
              ))}
              {computed.map((c) => (
                <div key={c.name}>
                  <dt className="text-xs text-ink-faint">{c.label}</dt>
                  <dd className="mt-0.5 text-sm">
                    <FieldValue
                      f={{ name: c.name, type: c.type === "timestamp" ? "date" : "text" }}
                      value={r[c.name]}
                    />
                  </dd>
                </div>
              ))}
            </dl>
            {hidden > 0 && (
              <button
                className="mt-3 text-xs text-accent-700 hover:underline dark:text-accent-300"
                aria-expanded={showEmpty}
                onClick={() => setShowEmpty(!showEmpty)}
              >
                {showEmpty ? t("common.hideEmpty") : t("common.showEmpty", { count: hidden })}
              </button>
            )}
          </Card>
          {extra}
        </div>
        <div className="min-w-0 space-y-4">
          <Card>
            <LinksPanel type={def.type} id={id} allow={linkTypes} writePerm={`${def.area}.write`} />
          </Card>
          <Card title={t("history.title")}>
            <History type={def.type} id={id} />
          </Card>
        </div>
      </div>
      <Modal open={editing} onClose={() => setEditing(false)} title={t("common.edit")} wide>
        <EntityForm
          def={def}
          initial={r}
          onCancel={() => setEditing(false)}
          onSaved={() => setEditing(false)}
        />
      </Modal>
    </div>
  );
}

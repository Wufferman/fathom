import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import {
  Button,
  Card,
  EmptyState,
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
  Table,
  Tabs,
  Textarea,
  UserName,
  UserSelect,
  formatDate,
  isOverdue,
  useCan,
  useMe,
  useMutateOp,
  useOp,
} from "@fathom/ui";

interface Task {
  id: string;
  title: string;
  description: string | null;
  due_at: string | null;
  assignee_id: string | null;
  status: string;
  source_type: string | null;
  source_id: string | null;
  recurrence_months: number | null;
}

export function Tasks() {
  const { t, i18n } = useTranslation();
  const can = useCan();
  const [tab, setTab] = useState<"mine" | "open" | "all">("mine");
  const tasks = useOp<Task[]>("tasks.list", tab === "mine" ? { mine: true } : {});
  const update = useMutateOp("tasks.update");
  const [adding, setAdding] = useState(false);
  const list = (tasks.data ?? []).filter((x) => tab === "all" || x.status !== "done");
  return (
    <div>
      <PageHeader
        title={t("nav.tasks")}
        actions={
          can("tasks.write") && (
            <Button variant="primary" onClick={() => setAdding(true)}>
              {t("tasks.new")}
            </Button>
          )
        }
      />
      <div className="mb-3">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: "mine", label: t("tasks.mine") },
            { value: "open", label: t("tasks.open") },
            { value: "all", label: t("common.all") },
          ]}
        />
      </div>
      {tasks.isLoading ? (
        <Spinner />
      ) : list.length === 0 ? (
        <EmptyState title={t("tasks.empty")} />
      ) : (
        <Card padded={false}>
          <Table head={["", t("field.title"), t("field.assignee_id"), t("field.due_at"), t("field.status")]}>
            {list.map((x) => (
              <tr key={x.id}>
                <td className="w-8 px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label={t("tasks.markDone")}
                    disabled={!can("tasks.write")}
                    checked={x.status === "done"}
                    onChange={(e) => update.mutate({ id: x.id, status: e.target.checked ? "done" : "open" })}
                  />
                </td>
                <td className="px-3 py-2">
                  <Link href={`/tasks/${x.id}`} className="font-medium hover:underline">
                    {x.title}
                  </Link>
                  {x.recurrence_months && (
                    <span className="ml-1 text-xs text-ink-faint" title={t("tasks.recurring")}>
                      ↻
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-sm">
                  <UserName id={x.assignee_id} />
                </td>
                <td
                  className={`px-3 py-2 text-sm ${x.status !== "done" && isOverdue(x.due_at) ? "font-medium text-red-600" : ""}`}
                >
                  {formatDate(x.due_at, i18n.language)}
                </td>
                <td className="px-3 py-2">
                  <StatusBadge status={x.status} />
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {adding && <TaskForm onClose={() => setAdding(false)} />}
    </div>
  );
}

export function TaskForm({
  onClose,
  task,
  source,
}: {
  onClose: () => void;
  task?: Task;
  source?: { type: string; id: string };
}) {
  const { t } = useTranslation();
  const me = useMe().data;
  const [, navigate] = useLocation();
  const [v, setV] = useState({
    title: task?.title ?? "",
    description: task?.description ?? "",
    dueAt: task?.due_at?.slice(0, 10) ?? "",
    assigneeId: task?.assignee_id ?? me?.id ?? null,
    recurrenceMonths: task?.recurrence_months ?? (null as number | null),
  });
  const save = useMutateOp<Task>(task ? "tasks.update" : "tasks.create", {
    onSuccess: (r) => {
      onClose();
      if (!task && !source) navigate(`/tasks/${r.id}`);
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={task ? t("common.edit") : t("tasks.new")}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button
            variant="primary"
            disabled={!v.title}
            onClick={() =>
              save.mutate({
                ...(task ? { id: task.id } : {}),
                title: v.title,
                description: v.description || null,
                dueAt: v.dueAt ? new Date(v.dueAt).toISOString() : null,
                assigneeId: v.assigneeId,
                recurrenceMonths: v.recurrenceMonths,
                ...(source ? { sourceType: source.type, sourceId: source.id } : {}),
              })
            }
          >
            {t("common.save")}
          </Button>
        </>
      }
    >
      <ErrorBox error={save.error} />
      <div className="space-y-3">
        <Field label={t("field.title")} htmlFor="tt">
          <Input id="tt" autoFocus value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
        </Field>
        <Field label={t("field.description")} htmlFor="td">
          <Textarea
            id="td"
            rows={3}
            value={v.description}
            onChange={(e) => setV({ ...v, description: e.target.value })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("field.assignee_id")} htmlFor="ta">
            <UserSelect id="ta" value={v.assigneeId} onChange={(x) => setV({ ...v, assigneeId: x })} />
          </Field>
          <Field label={t("field.due_at")} htmlFor="tdu">
            <Input
              id="tdu"
              type="date"
              value={v.dueAt}
              onChange={(e) => setV({ ...v, dueAt: e.target.value })}
            />
          </Field>
          <Field label={t("tasks.recurrence")} htmlFor="tr">
            <Select
              id="tr"
              value={String(v.recurrenceMonths ?? "")}
              onChange={(e) =>
                setV({ ...v, recurrenceMonths: e.target.value ? Number(e.target.value) : null })
              }
              placeholder={t("tasks.once")}
              options={[1, 3, 6, 12].map((m) => ({
                value: String(m),
                label: t("requirement.months", { count: m }),
              }))}
            />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

export function TaskDetail({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const can = useCan();
  const [, navigate] = useLocation();
  const task = useOp<Task>("tasks.get", { id });
  const update = useMutateOp("tasks.update");
  const del = useMutateOp("tasks.delete", { onSuccess: () => navigate("/tasks") });
  const [editing, setEditing] = useState(false);
  if (task.isLoading) return <Spinner />;
  if (!task.data) return <ErrorBox error={task.error} />;
  const x = task.data;
  return (
    <div>
      <PageHeader
        crumbs={
          <Link href="/tasks" className="hover:underline">
            {t("nav.tasks")}
          </Link>
        }
        title={x.title}
        actions={
          can("tasks.write") && (
            <>
              {x.status !== "done" && (
                <Button variant="primary" size="sm" onClick={() => update.mutate({ id, status: "done" })}>
                  {t("tasks.markDone")}
                </Button>
              )}
              <Button size="sm" onClick={() => setEditing(true)}>
                {t("common.edit")}
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => confirm(t("common.confirmDelete")) && del.mutate({ id })}
              >
                {t("common.delete")}
              </Button>
            </>
          )
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <dl className="grid grid-cols-3 gap-y-2 text-sm">
              <dt className="text-ink-muted">{t("field.status")}</dt>
              <dd className="col-span-2">
                <StatusBadge status={x.status} />
              </dd>
              <dt className="text-ink-muted">{t("field.assignee_id")}</dt>
              <dd className="col-span-2">
                <UserName id={x.assignee_id} />
              </dd>
              <dt className="text-ink-muted">{t("field.due_at")}</dt>
              <dd className="col-span-2">{formatDate(x.due_at, i18n.language)}</dd>
              {x.recurrence_months && (
                <>
                  <dt className="text-ink-muted">{t("tasks.recurrence")}</dt>
                  <dd className="col-span-2">{t("requirement.months", { count: x.recurrence_months })}</dd>
                </>
              )}
            </dl>
            {x.description && <p className="mt-3 whitespace-pre-wrap text-sm">{x.description}</p>}
          </Card>
          <Card>
            <LinksPanel type="task" id={id} writePerm="tasks.write" />
          </Card>
        </div>
        <Card title={t("history.title")}>
          <History type="task" id={id} />
        </Card>
      </div>
      {editing && <TaskForm task={x} onClose={() => setEditing(false)} />}
    </div>
  );
}

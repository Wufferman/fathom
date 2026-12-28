import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Card,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageHeader,
  Spinner,
  Table,
  useApi,
  useMe,
  useMutateOp,
  useOp,
} from "@fathom/ui";
import { ROLES } from "@fathom/core";

interface U {
  id: string;
  email: string;
  displayName: string;
  roles: string[];
  active: boolean;
  experienceMode: string;
  mfaEnabled?: boolean;
  sso?: boolean;
  lastLoginAt?: string | null;
}

export function UsersAdmin() {
  const { t } = useTranslation();
  const api = useApi();
  const me = useMe().data;
  const users = useOp<U[]>("users.list");
  const [edit, setEdit] = useState<U | "new" | null>(null);
  if (!users.data) return <Spinner />;
  return (
    <div>
      <PageHeader
        title={t("nav.users")}
        subtitle={api.runtime === "local" ? t("users.demoNote") : undefined}
        actions={
          <Button variant="primary" onClick={() => setEdit("new")}>
            {t("users.new")}
          </Button>
        }
      />
      <Card padded={false}>
        <Table head={[t("profile.displayName"), t("auth.email"), t("users.roles"), t("users.status"), ""]}>
          {users.data.map((u) => (
            <tr key={u.id}>
              <td className="px-3 py-2 text-sm font-medium">
                {u.displayName}
                {u.id === me?.id && <span className="ml-1 text-xs text-ink-faint">({t("users.you")})</span>}
              </td>
              <td className="px-3 py-2 text-sm">{u.email}</td>
              <td className="px-3 py-2">
                <div className="flex flex-wrap gap-1">
                  {u.roles.map((r) => (
                    <Badge key={r} tone={r === "admin" ? "violet" : "neutral"}>
                      {t(`role.${r}`, { defaultValue: r })}
                    </Badge>
                  ))}
                </div>
              </td>
              <td className="px-3 py-2">
                <div className="flex flex-wrap gap-1">
                  {u.active ? (
                    <Badge tone="green">{t("users.active")}</Badge>
                  ) : (
                    <Badge>{t("users.inactive")}</Badge>
                  )}
                  {u.mfaEnabled && <Badge tone="violet">2FA</Badge>}
                  {u.sso && <Badge>SSO</Badge>}
                </div>
              </td>
              <td className="px-3 py-2 text-right">
                <Button size="sm" onClick={() => setEdit(u)}>
                  {t("common.edit")}
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card className="mt-4" title={t("users.roleGuide")}>
        <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
          {ROLES.map((r) => (
            <Fragment key={r}>
              <dt className="font-medium">{t(`role.${r}`)}</dt>
              <dd className="text-ink-muted">{t(`roleHelp.${r}`)}</dd>
            </Fragment>
          ))}
        </dl>
      </Card>
      {edit && <UserDialog user={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function UserDialog({ user, onClose }: { user: U | null; onClose: () => void }) {
  const { t } = useTranslation();
  const api = useApi();
  const [v, setV] = useState({
    email: user?.email ?? "",
    displayName: user?.displayName ?? "",
    roles: user?.roles ?? ["contributor"],
    active: user?.active ?? true,
    password: "",
  });
  const save = useMutateOp(user ? "users.update" : "users.create", { onSuccess: onClose });
  const submit = () => {
    const pw = v.password ? { password: v.password } : {};
    if (user)
      save.mutate({ id: user.id, displayName: v.displayName, roles: v.roles, active: v.active, ...pw });
    else save.mutate({ email: v.email, displayName: v.displayName, roles: v.roles, ...pw });
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={user ? user.displayName : t("users.new")}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button
            variant="primary"
            disabled={
              !v.displayName ||
              !v.roles.length ||
              (!user && !v.email) ||
              (v.password !== "" && v.password.length < 10)
            }
            onClick={submit}
          >
            {t("common.save")}
          </Button>
        </>
      }
    >
      <ErrorBox error={save.error} />
      <div className="space-y-3">
        {!user && (
          <Field label={t("auth.email")} htmlFor="ue">
            <Input
              id="ue"
              type="email"
              value={v.email}
              onChange={(e) => setV({ ...v, email: e.target.value })}
            />
          </Field>
        )}
        <Field label={t("profile.displayName")} htmlFor="un">
          <Input
            id="un"
            value={v.displayName}
            onChange={(e) => setV({ ...v, displayName: e.target.value })}
          />
        </Field>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">{t("users.roles")}</legend>
          <div className="flex flex-wrap gap-3">
            {ROLES.map((r) => (
              <label key={r} className="flex items-center gap-1 text-sm">
                <input
                  type="checkbox"
                  checked={v.roles.includes(r)}
                  onChange={(e) =>
                    setV({ ...v, roles: e.target.checked ? [...v.roles, r] : v.roles.filter((x) => x !== r) })
                  }
                />{" "}
                {t(`role.${r}`)}
              </label>
            ))}
          </div>
        </fieldset>
        {api.runtime === "server" && (
          <Field
            label={user ? t("users.resetPassword") : t("auth.password")}
            help={t("auth.passwordRule")}
            htmlFor="up"
          >
            <Input
              id="up"
              type="password"
              autoComplete="new-password"
              value={v.password}
              onChange={(e) => setV({ ...v, password: e.target.value })}
            />
          </Field>
        )}
        {user && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={v.active}
              onChange={(e) => setV({ ...v, active: e.target.checked })}
            />{" "}
            {t("users.active")}
          </label>
        )}
        {user?.mfaEnabled && <ResetMfa user={user} />}
      </div>
    </Modal>
  );
}

function ResetMfa({ user }: { user: U }) {
  const { t } = useTranslation();
  const reset = useMutateOp("users.resetMfa");
  return (
    <div>
      <ErrorBox error={reset.error} />
      <Button
        size="sm"
        variant="danger"
        disabled={reset.isPending || reset.isSuccess}
        onClick={() => {
          if (confirm(t("mfa.resetConfirm", { name: user.displayName }))) reset.mutate({ id: user.id });
        }}
      >
        {t("mfa.reset")}
      </Button>
    </div>
  );
}

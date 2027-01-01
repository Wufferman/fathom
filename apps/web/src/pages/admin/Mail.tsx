import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  Card,
  ErrorBox,
  Field,
  Input,
  Menu,
  MenuItem,
  PageHeader,
  Select,
  Spinner,
  useMe,
  useMutateOp,
  useOp,
} from "@fathom/ui";

type Security = "starttls" | "tls" | "auto";
interface MailView {
  available: boolean;
  source: "saved" | "environment" | "none";
  hasDefaults: boolean;
  host: string;
  port: number;
  security: Security;
  allowUntrusted: boolean;
  username: string;
  from: string;
  notifyTo: string[];
  address: string | null;
  hasPassword: boolean;
  passwordLost: boolean;
  encrypted: boolean;
}
const PORTS: Record<Security, string> = { starttls: "587", tls: "465", auto: "25" };

/** Admin → Mail: the server Fathom sends through, set here rather than in the server's environment. */
export function MailAdmin() {
  const { t } = useTranslation();
  const me = useMe().data;
  const mail = useOp<MailView>("mail.get");
  const [v, setV] = useState<Omit<MailView, "notifyTo" | "port"> & { port: string; notifyTo: string }>();
  /** null: keep the saved one. */
  const [password, setPassword] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  const save = useMutateOp("mail.update", {
    onSuccess: () => {
      test.reset();
      // Here, since a new password alone leaves the settings as they were, and the effect below then does not run.
      setChanged(false);
      setPassword((p) => (p ? null : p));
    },
  });
  const reset = useMutateOp("mail.reset", { onSuccess: () => test.reset() });
  const test = useMutateOp<{ to: string }>("mail.test", { invalidate: false });
  useEffect(() => {
    if (!mail.data) return;
    setV({
      ...mail.data,
      port: String(mail.data.port),
      notifyTo: mail.data.notifyTo.join(", "),
      address: mail.data.address ?? (mail.data.available ? window.location.origin : ""),
    });
    setPassword(mail.data.hasPassword ? null : "");
    setChanged(false);
  }, [mail.data]);
  if (mail.error) return <ErrorBox error={mail.error} />;
  if (!mail.data || !v) return <Spinner />;
  const m = mail.data;
  const off = !m.available;
  const set = (patch: Partial<typeof v>) => {
    setChanged(true);
    setV({ ...v, ...patch });
  };
  const submit = () =>
    save.mutate({
      host: v.host.trim(),
      port: Number(v.port),
      security: v.security,
      allowUntrusted: v.allowUntrusted,
      username: v.username.trim(),
      ...(password === null ? {} : { password }),
      from: v.from.trim(),
      notifyTo: v.notifyTo
        .split(/[\s,;]+/)
        .map((x) => x.trim())
        .filter(Boolean),
      address: v.address?.trim() || null,
    });
  const note = off
    ? t("mail.demo")
    : m.passwordLost
      ? t("mail.passwordLost")
      : m.source === "environment"
        ? t("mail.fromEnvironment")
        : m.source === "none"
          ? t("mail.none")
          : null;
  return (
    <div className="max-w-3xl">
      <PageHeader
        title={t("nav.mail")}
        subtitle={t("mail.subtitle")}
        actions={
          m.source === "saved" && (
            <Menu title={t("common.more")}>
              <MenuItem
                className="text-red-600"
                onClick={() =>
                  confirm(t(m.hasDefaults ? "mail.resetConfirm" : "mail.removeConfirm")) && reset.mutate({})
                }
              >
                {t(m.hasDefaults ? "mail.reset" : "mail.remove")}
              </MenuItem>
            </Menu>
          )
        }
      />
      {note && (
        <p
          role="note"
          className="mb-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          {note}
        </p>
      )}
      <Card>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <ErrorBox error={save.error ?? reset.error} />
          <fieldset disabled={off} className="space-y-3 disabled:opacity-60">
            <div className="grid gap-3 sm:grid-cols-[1fr_14rem_6rem]">
              <Field label={t("mail.host")} htmlFor="m-host">
                <Input
                  id="m-host"
                  required
                  placeholder="smtp.example.com"
                  value={v.host}
                  onChange={(e) => set({ host: e.target.value })}
                />
              </Field>
              <Field label={t("mail.security")} htmlFor="m-security">
                <Select
                  id="m-security"
                  value={v.security}
                  onChange={(e) => {
                    const security = e.target.value as Security;
                    // The usual port follows, unless another was typed.
                    const usual = Object.values(PORTS).includes(v.port);
                    set({ security, port: usual ? PORTS[security] : v.port });
                  }}
                  options={(["starttls", "tls", "auto"] as const).map((s) => ({
                    value: s,
                    label: t(`mail.security_${s}`),
                  }))}
                />
              </Field>
              <Field label={t("mail.port")} htmlFor="m-port">
                <Input
                  id="m-port"
                  required
                  inputMode="numeric"
                  pattern="[0-9]+"
                  value={v.port}
                  onChange={(e) => set({ port: e.target.value })}
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("mail.username")} help={t("mail.usernameHelp")} htmlFor="m-user">
                <Input
                  id="m-user"
                  autoComplete="off"
                  value={v.username}
                  onChange={(e) => set({ username: e.target.value })}
                />
              </Field>
              <Field
                label={t("mail.password")}
                help={off || m.encrypted ? undefined : t("mail.notEncrypted")}
                htmlFor="m-pass"
              >
                <Input
                  id="m-pass"
                  type="password"
                  autoComplete="new-password"
                  placeholder={m.hasPassword ? t("mail.passwordKept") : undefined}
                  value={password ?? ""}
                  onChange={(e) => {
                    setChanged(true);
                    setPassword(e.target.value || (m.hasPassword && v.username ? null : ""));
                  }}
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("mail.from")} htmlFor="m-from">
                <Input
                  id="m-from"
                  required
                  placeholder="Fathom <isms@example.com>"
                  value={v.from}
                  onChange={(e) => set({ from: e.target.value })}
                />
              </Field>
              <Field label={t("mail.address")} help={t("mail.addressHelp")} htmlFor="m-address">
                <Input
                  id="m-address"
                  placeholder="https://isms.example.com"
                  value={v.address ?? ""}
                  onChange={(e) => set({ address: e.target.value })}
                />
              </Field>
            </div>
            <Field label={t("mail.notifyTo")} help={t("mail.notifyToHelp")} htmlFor="m-notify">
              <Input
                id="m-notify"
                placeholder="security@example.com"
                value={v.notifyTo}
                onChange={(e) => set({ notifyTo: e.target.value })}
              />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={v.allowUntrusted}
                onChange={(e) => set({ allowUntrusted: e.target.checked })}
              />
              {t("mail.allowUntrusted")}
            </label>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button type="submit" variant="primary" disabled={save.isPending || !changed}>
                {t("common.save")}
              </Button>
              <Button
                disabled={changed || m.source === "none" || m.passwordLost || test.isPending}
                title={changed ? t("mail.saveFirst") : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  test.mutate({});
                }}
              >
                {test.isPending ? t("mail.testing") : t("mail.test", { email: me?.email })}
              </Button>
              {save.isSuccess && !changed && !test.data && !test.error && (
                <span role="status" className="text-sm text-emerald-700">
                  {t("common.saved")}
                </span>
              )}
              {test.data && (
                <span role="status" className="text-sm text-emerald-700">
                  {t("mail.tested", { email: test.data.to })}
                </span>
              )}
            </div>
            <ErrorBox error={test.error} />
          </fieldset>
        </form>
      </Card>
    </div>
  );
}

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MfaCard } from "./MfaCard";
import {
  Badge,
  Button,
  Card,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Select,
  Spinner,
  useApi,
  useMe,
  useMutateOp,
} from "@fathom/ui";

export function Profile() {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const api = useApi();
  const update = useMutateOp("users.updateMe");
  const pw = useMutateOp("users.changePassword", {
    invalidate: false,
    onSuccess: () => {
      setCur("");
      setNext("");
      setDone(true);
    },
  });
  const [name, setName] = useState<string | null>(null);
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [done, setDone] = useState(false);
  if (!me.data) return <Spinner />;
  const u = me.data;
  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader title={t("nav.profile")} />
      <Card>
        <ErrorBox error={update.error} />
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">
            {u.email} ·{" "}
            {u.roles.map((r) => (
              <Badge key={r}>{t(`role.${r}`, { defaultValue: r })}</Badge>
            ))}
          </p>
          <Field label={t("profile.displayName")} htmlFor="pn">
            <div className="flex gap-2">
              <Input id="pn" value={name ?? u.displayName} onChange={(e) => setName(e.target.value)} />
              {name !== null && name !== u.displayName && (
                <Button
                  onClick={() => update.mutate({ displayName: name }, { onSuccess: () => setName(null) })}
                >
                  {t("common.save")}
                </Button>
              )}
            </div>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("experience.label")} help={t(`experience.help.${u.experienceMode}`)} htmlFor="pe">
              <Select
                id="pe"
                value={u.experienceMode}
                onChange={(e) => update.mutate({ experienceMode: e.target.value })}
                options={["simple", "standard", "expert"].map((x) => ({
                  value: x,
                  label: t(`experience.${x}`),
                }))}
              />
            </Field>
            <Field label={t("profile.language")} htmlFor="pl">
              <Select
                id="pl"
                value={u.locale ?? i18n.language}
                onChange={(e) => {
                  localStorage.setItem("fathom-lang", e.target.value);
                  void i18n.changeLanguage(e.target.value);
                  update.mutate({ locale: e.target.value });
                }}
                options={[
                  { value: "en", label: "English" },
                  { value: "da", label: "Dansk" },
                ]}
              />
            </Field>
          </div>
        </div>
      </Card>
      {api.runtime === "server" && (
        <Card title={t("profile.password")}>
          <ErrorBox error={pw.error} />
          {done && (
            <p role="status" className="mb-2 text-sm text-emerald-700">
              {t("profile.passwordChanged")}
            </p>
          )}
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              pw.mutate({ current: cur, next });
            }}
          >
            <Field label={t("profile.current")} htmlFor="pc">
              <Input
                id="pc"
                type="password"
                autoComplete="current-password"
                value={cur}
                onChange={(e) => setCur(e.target.value)}
              />
            </Field>
            <Field label={t("profile.new")} help={t("auth.passwordRule")} htmlFor="pnw">
              <Input
                id="pnw"
                type="password"
                autoComplete="new-password"
                minLength={10}
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
            </Field>
            <div>
              <Button type="submit" disabled={!cur || next.length < 10}>
                {t("profile.changePassword")}
              </Button>
            </div>
          </form>
        </Card>
      )}
      {api.runtime === "server" && <MfaCard />}
    </div>
  );
}

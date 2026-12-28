import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BrandMark, Button, ErrorBox, Field, Input, useApi, useBranding } from "@fathom/ui";
import { useQueryClient } from "@tanstack/react-query";

function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  const brand = useBranding();
  const { t } = useTranslation();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-canvas p-4">
      <div className="w-full max-w-sm rounded-xl border border-line bg-surface p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <BrandMark size={36} />
          <div className="min-w-0">
            <div className="font-semibold leading-tight">{brand.name}</div>
            {brand.tagline && <div className="truncate text-xs text-ink-faint">{brand.tagline}</div>}
          </div>
        </div>
        <h1 className="mb-4 text-lg font-semibold">{title}</h1>
        {children}
      </div>
      {!brand.hidePoweredBy && brand.name !== "Fathom" && (
        <p className="text-xs text-ink-faint">{t("branding.poweredBy")}</p>
      )}
    </main>
  );
}

export function Login() {
  const { t } = useTranslation();
  const api = useApi();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needCode, setNeedCode] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [sso, setSso] = useState<{ label: string; loginUrl: string } | null>(null);
  const ssoError = new URLSearchParams(location.search).get("sso_error");
  useEffect(() => {
    if (api.runtime !== "server") return;
    void fetch("/api/auth/providers", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((p: { oidc: { label: string; loginUrl: string } | null } | null) => setSso(p?.oidc ?? null))
      .catch(() => undefined);
  }, [api.runtime]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api.call("auth.login", needCode ? { email, password, code } : { email, password });
      await qc.invalidateQueries();
    } catch (x) {
      if ((x as { code?: string }).code === "mfa_required") setNeedCode(true);
      else setErr(x);
      if (needCode) setCode("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthFrame title={t(needCode ? "mfa.title" : "auth.signIn")}>
      {ssoError && (
        <div className="mb-3">
          <ErrorBox
            error={{
              message: t("auth.ssoError", {
                reason: t(`sso.${ssoError.replace(/^sso_/, "")}`, { defaultValue: ssoError }),
              }),
            }}
          />
        </div>
      )}
      {sso && !needCode && (
        <>
          <a
            href={`/api${sso.loginUrl.replace(/^\/api/, "")}`}
            className="flex w-full items-center justify-center rounded-md bg-accent-600 px-3 py-2 text-sm font-medium text-white hover:bg-accent-700"
          >
            {sso.label}
          </a>
          <div className="my-3 flex items-center gap-2 text-xs text-ink-faint">
            <span className="h-px flex-1 bg-line" />
            {t("auth.or")}
            <span className="h-px flex-1 bg-line" />
          </div>
        </>
      )}
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox error={err} />
        {needCode ? (
          <>
            <Field label={t("auth.code")} help={t("auth.codeHelp")} htmlFor="lc">
              <Input
                id="lc"
                autoComplete="one-time-code"
                inputMode="text"
                required
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>
            <Button type="submit" variant="primary" className="w-full" disabled={busy || !code.trim()}>
              {t("auth.verify")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={() => {
                setNeedCode(false);
                setCode("");
                setPassword("");
                setErr(null);
              }}
            >
              {t("auth.back")}
            </Button>
          </>
        ) : (
          <>
            <Field label={t("auth.email")} htmlFor="le">
              <Input
                id="le"
                type="email"
                autoComplete="username"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label={t("auth.password")} htmlFor="lp">
              <Input
                id="lp"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <Button type="submit" variant="primary" className="w-full" disabled={busy}>
              {t("auth.signIn")}
            </Button>
          </>
        )}
      </form>
    </AuthFrame>
  );
}

export function Bootstrap() {
  const { t } = useTranslation();
  const api = useApi();
  const qc = useQueryClient();
  const [v, setV] = useState({ orgName: "", displayName: "", email: "", password: "" });
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api.call("setup.bootstrap", v);
      await api.call("auth.login", { email: v.email, password: v.password });
      await qc.invalidateQueries();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthFrame title={t("auth.bootstrapTitle")}>
      <p className="mb-3 text-sm text-ink-muted">{t("auth.bootstrapText")}</p>
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox error={err} />
        <Field label={t("setup.orgName")} htmlFor="bo">
          <Input
            id="bo"
            required
            value={v.orgName}
            onChange={(e) => setV({ ...v, orgName: e.target.value })}
          />
        </Field>
        <Field label={t("profile.displayName")} htmlFor="bn">
          <Input
            id="bn"
            required
            value={v.displayName}
            onChange={(e) => setV({ ...v, displayName: e.target.value })}
          />
        </Field>
        <Field label={t("auth.email")} htmlFor="be">
          <Input
            id="be"
            type="email"
            autoComplete="username"
            required
            value={v.email}
            onChange={(e) => setV({ ...v, email: e.target.value })}
          />
        </Field>
        <Field label={t("auth.password")} help={t("auth.passwordRule")} htmlFor="bp">
          <Input
            id="bp"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            value={v.password}
            onChange={(e) => setV({ ...v, password: e.target.value })}
          />
        </Field>
        <Button type="submit" variant="primary" className="w-full" disabled={busy}>
          {t("auth.createAdmin")}
        </Button>
      </form>
    </AuthFrame>
  );
}

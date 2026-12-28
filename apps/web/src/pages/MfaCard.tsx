import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import QRCode from "qrcode";
import { Badge, Button, Card, ErrorBox, Field, Input, useBranding, useMe, useMutateOp } from "@fathom/ui";
import { downloadBlob } from "./DemoBanner";

/** Profile card: enrol, re-key recovery codes or turn off TOTP two-step verification. */
export function MfaCard() {
  const { t } = useTranslation();
  const me = useMe().data;
  const brand = useBranding();
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const begin = useMutateOp<{ secret: string; uri: string }>("auth.mfa.begin", {
    invalidate: false,
    onSuccess: (r) => {
      setSetup(r);
      setPassword("");
    },
  });
  const confirm = useMutateOp<{ recoveryCodes: string[] }>("auth.mfa.confirm", {
    onSuccess: (r) => {
      setCodes(r.recoveryCodes);
      setSetup(null);
      setCode("");
    },
  });
  const regen = useMutateOp<{ recoveryCodes: string[] }>("auth.mfa.recoveryCodes", {
    invalidate: false,
    onSuccess: (r) => {
      setCodes(r.recoveryCodes);
      setPassword("");
    },
  });
  const disable = useMutateOp("auth.mfa.disable", { onSuccess: () => setPassword("") });

  useEffect(() => {
    if (!setup) return setQr(null);
    let live = true;
    void QRCode.toDataURL(setup.uri, { margin: 1, width: 200, errorCorrectionLevel: "M" }).then(
      (d) => live && setQr(d),
    );
    return () => {
      live = false;
    };
  }, [setup]);

  if (!me) return null;
  const error = begin.error ?? confirm.error ?? regen.error ?? disable.error;
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          {t("mfa.title")}{" "}
          {me.mfaEnabled ? <Badge tone="green">{t("mfa.on")}</Badge> : <Badge>{t("mfa.off")}</Badge>}
        </span>
      }
    >
      <div className="space-y-3" data-testid="mfa-card">
        <ErrorBox error={error} />
        {me.sso && !me.mfaEnabled ? (
          <p className="text-sm text-ink-muted">{t("mfa.sso")}</p>
        ) : codes ? (
          <div className="space-y-2">
            <h3 className="font-medium">{t("mfa.recoveryTitle")}</h3>
            <p className="text-sm text-ink-muted">{t("mfa.recoveryText")}</p>
            <ul
              className="grid grid-cols-2 gap-1 rounded-md bg-subtle p-3 font-mono text-sm"
              aria-label={t("mfa.recoveryTitle")}
            >
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Button
                onClick={() =>
                  downloadBlob(
                    new Blob([`${brand.name} recovery codes for ${me.email}\n\n${codes.join("\n")}\n`], {
                      type: "text/plain",
                    }),
                    "fathom-recovery-codes.txt",
                  )
                }
              >
                {t("mfa.download")}
              </Button>
              <Button variant="primary" onClick={() => setCodes(null)}>
                {t("mfa.saved")}
              </Button>
            </div>
          </div>
        ) : setup ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              confirm.mutate({ code });
            }}
          >
            <p className="text-sm text-ink-muted">{t("mfa.scan")}</p>
            <div className="flex flex-wrap items-center gap-4">
              {qr && (
                <img
                  src={qr}
                  width={200}
                  height={200}
                  alt="QR code"
                  className="rounded border border-line bg-white"
                />
              )}
              <div className="text-sm">
                <div className="text-ink-muted">{t("mfa.key")}</div>
                <code className="break-all font-mono" data-testid="mfa-secret">
                  {setup.secret.replace(/(.{4})/g, "$1 ").trim()}
                </code>
              </div>
            </div>
            <Field label={t("mfa.enterCode")} htmlFor="mfa-code">
              <Input
                id="mfa-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\s*\d{6}\s*"
                maxLength={8}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>
            <div className="flex gap-2">
              <Button
                variant="primary"
                type="submit"
                disabled={!/^\s*\d{6}\s*$/.test(code) || confirm.isPending}
              >
                {t("mfa.activate")}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setSetup(null)}>
                {t("common.cancel")}
              </Button>
            </div>
          </form>
        ) : (
          <form className="space-y-3" onSubmit={(e) => e.preventDefault()}>
            {!me.mfaEnabled && <p className="text-sm text-ink-muted">{t("mfa.intro")}</p>}
            <Field label={t("mfa.confirmPassword")} htmlFor="mfa-pw">
              <Input
                id="mfa-pw"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              {me.mfaEnabled ? (
                <>
                  <Button disabled={!password} onClick={() => regen.mutate({ password })}>
                    {t("mfa.newCodes")}
                  </Button>
                  <Button variant="danger" disabled={!password} onClick={() => disable.mutate({ password })}>
                    {t("mfa.turnOff")}
                  </Button>
                </>
              ) : (
                <Button
                  variant="primary"
                  disabled={!password || begin.isPending}
                  onClick={() => begin.mutate({ password })}
                >
                  {t("mfa.setUp")}
                </Button>
              )}
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}

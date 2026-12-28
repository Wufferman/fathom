import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_LOGO_BYTES, SHADES, accentPalette, contrastRatio, type Branding } from "@fathom/core";
import {
  BrandMark,
  Button,
  Card,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  useBranding,
  useCan,
  useMutateOp,
} from "@fathom/ui";

const HEX = /^#[0-9a-fA-F]{6}$/;
const TYPES = ["image/png", "image/svg+xml", "image/jpeg", "image/webp"];

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function LogoInput({
  id,
  label,
  value,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string | null;
  disabled: boolean;
  onChange: (v: string | null) => void;
}) {
  const { t } = useTranslation();
  const [err, setErr] = useState<string | null>(null);
  return (
    <Field label={label} help={t("branding.logoHelp")} error={err} htmlFor={id}>
      <div className="flex items-center gap-3">
        <span className="flex h-12 min-w-12 items-center justify-center rounded border border-line bg-surface px-2">
          {value ? (
            <img src={value} alt="" className="h-7 max-w-40 object-contain" />
          ) : (
            <span className="text-xs text-ink-faint">—</span>
          )}
        </span>
        <input
          id={id}
          type="file"
          accept={TYPES.join(",")}
          disabled={disabled}
          className="text-sm file:mr-2 file:rounded file:border file:border-line file:bg-surface file:px-2 file:py-1"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            if (!TYPES.includes(f.type)) return setErr(t("branding.badType"));
            if (f.size > MAX_LOGO_BYTES) return setErr(t("branding.tooLarge"));
            setErr(null);
            onChange(await readDataUrl(f));
          }}
        />
        {value && !disabled && (
          <Button size="sm" onClick={() => onChange(null)}>
            {t("branding.remove")}
          </Button>
        )}
      </div>
    </Field>
  );
}

export function BrandingAdmin() {
  const { t } = useTranslation();
  const can = useCan();
  const current = useBranding();
  const [v, setV] = useState<Branding>(current);
  const [saved, setSaved] = useState(false);
  const save = useMutateOp("branding.update", { onSuccess: () => setSaved(true) });
  useEffect(() => setV(current), [current]);

  const ro = current.locked || !can("admin.org");
  const set = <K extends keyof Branding>(k: K, val: Branding[K]) => {
    setSaved(false);
    setV((x) => ({ ...x, [k]: val }));
  };
  const valid = HEX.test(v.accent);
  const palette = useMemo(
    () => accentPalette(valid ? v.accent : current.accent),
    [v.accent, valid, current.accent],
  );
  const ratio = contrastRatio("#ffffff", palette[600]);
  const ratioText = ratio.toFixed(1);

  return (
    <div className="max-w-3xl">
      <PageHeader title={t("nav.branding")} subtitle={t("branding.subtitle")} />
      {current.locked && (
        <p
          role="note"
          className="mb-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          {t("branding.locked")}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_16rem]">
        <Card>
          <ErrorBox error={save.error} />
          <div className="space-y-3">
            <Field label={t("branding.name")} htmlFor="b-name">
              <Input
                id="b-name"
                maxLength={40}
                disabled={ro}
                value={v.name}
                onChange={(e) => set("name", e.target.value)}
              />
            </Field>
            <Field label={t("branding.tagline")} htmlFor="b-tag">
              <Input
                id="b-tag"
                maxLength={80}
                disabled={ro}
                value={v.tagline ?? ""}
                onChange={(e) => set("tagline", e.target.value || null)}
              />
            </Field>
            <Field label={t("branding.accent")} help={t("branding.accentHelp")} htmlFor="b-accent">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label={t("branding.accent")}
                  disabled={ro}
                  value={valid ? v.accent : current.accent}
                  onChange={(e) => set("accent", e.target.value)}
                  className="h-9 w-12 cursor-pointer rounded border border-line"
                />
                <Input
                  id="b-accent"
                  className="w-32 font-mono"
                  disabled={ro}
                  value={v.accent}
                  onChange={(e) => set("accent", e.target.value.trim())}
                  aria-invalid={!valid}
                />
              </div>
            </Field>
            <LogoInput
              id="b-logo"
              label={t("branding.logo")}
              value={v.logo}
              disabled={ro}
              onChange={(x) => set("logo", x)}
            />
            <LogoInput
              id="b-logo-dark"
              label={t("branding.logoDark")}
              value={v.logoDark}
              disabled={ro}
              onChange={(x) => set("logoDark", x)}
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                disabled={ro}
                checked={v.hidePoweredBy}
                onChange={(e) => set("hidePoweredBy", e.target.checked)}
              />
              {t("branding.hidePoweredBy")}
            </label>
            {!ro && (
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button
                  variant="primary"
                  disabled={!valid || !v.name.trim() || save.isPending}
                  onClick={() =>
                    save.mutate({
                      name: v.name.trim(),
                      tagline: v.tagline?.trim() || null,
                      accent: v.accent.toLowerCase(),
                      logo: v.logo,
                      logoDark: v.logoDark,
                      hidePoweredBy: v.hidePoweredBy,
                    })
                  }
                >
                  {t("common.save")}
                </Button>
                {current.customised && (
                  <Button
                    onClick={() => {
                      if (confirm(t("branding.resetConfirm"))) save.mutate({ reset: true });
                    }}
                  >
                    {t("branding.reset")}
                  </Button>
                )}
                {saved && (
                  <span role="status" className="text-sm text-emerald-700">
                    {t("common.saved")}
                  </span>
                )}
              </div>
            )}
          </div>
        </Card>
        <Card title={t("branding.preview")}>
          <div className="space-y-4">
            <div className="flex items-center gap-2 font-semibold">
              <BrandMark size={28} preview={v} />
              <span>{v.name || "—"}</span>
            </div>
            {v.tagline && <p className="text-sm text-ink-muted">{v.tagline}</p>}
            <button
              type="button"
              className="rounded-md px-3 py-1.5 text-sm font-medium text-white"
              style={{ background: palette[600] }}
            >
              {t("branding.sampleButton")}
            </button>
            <p
              className={
                ratio >= 4.5 ? "text-xs text-ink-faint" : "text-xs font-medium text-red-700 dark:text-red-400"
              }
              role={ratio >= 4.5 ? undefined : "alert"}
            >
              {ratio >= 4.5
                ? t("branding.contrastOk", { ratio: ratioText })
                : t("branding.contrastWarn", { ratio: ratioText })}
            </p>
            <div>
              <p className="mb-1 text-xs text-ink-faint">{t("branding.palette")}</p>
              <div className="flex overflow-hidden rounded" data-testid="palette">
                {SHADES.map((s) => (
                  <span
                    key={s}
                    title={`${s} ${palette[s]}`}
                    className="h-6 flex-1"
                    style={{ background: palette[s] }}
                  />
                ))}
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

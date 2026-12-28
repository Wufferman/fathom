import { useState } from "react";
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
  Select,
  Spinner,
  useApi,
  useCan,
  useModules,
  type ModuleInfo,
} from "@fathom/ui";
import { ApiError } from "@fathom/core";
import { useQueryClient } from "@tanstack/react-query";

const CATEGORY_ORDER = ["core", "risk", "operations", "assurance", "governance", "people", "integration"];

export function ModulesAdmin() {
  const { t } = useTranslation();
  const can = useCan();
  const api = useApi();
  const qc = useQueryClient();
  const mods = useModules();
  const [err, setErr] = useState<unknown>(null);
  const [settings, setSettings] = useState<ModuleInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!mods.data) return <Spinner />;
  const admin = can("admin.modules");
  const name = (id: string) =>
    t(`module.${id}`, { defaultValue: mods.data!.find((m) => m.id === id)?.displayName ?? id });

  const toggle = async (m: ModuleInfo, enabled: boolean) => {
    setErr(null);
    setBusy(m.id);
    try {
      await api.call("modules.setEnabled", { id: m.id, enabled });
    } catch (e) {
      if (e instanceof ApiError && e.code === "dependency_required") {
        const missing = (e.details as { missing: string[] }).missing;
        if (confirm(t("modules.enableDeps", { list: missing.map(name).join(", ") })))
          await api.call("modules.setEnabled", { id: m.id, enabled, withDependencies: true }).catch(setErr);
      } else setErr(e);
    } finally {
      setBusy(null);
      await qc.invalidateQueries();
    }
  };

  const groups = [...new Set(mods.data.map((m) => m.category))].sort(
    (a, b) => CATEGORY_ORDER.indexOf(a) - CATEGORY_ORDER.indexOf(b),
  );
  return (
    <div>
      <PageHeader title={t("nav.modules")} subtitle={t("modules.subtitle")} />
      <ErrorBox error={err} />
      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g}>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
              {t(`category.${g}`, { defaultValue: g })}
            </h2>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {mods.data
                .filter((m) => m.category === g)
                .map((m) => (
                  <Card key={m.id}>
                    <div className="flex items-start gap-3" data-testid={`module-${m.id}`}>
                      <div className="flex-1">
                        <div className="font-medium">
                          {name(m.id)} {m.core && <Badge>{t("modules.core")}</Badge>}
                        </div>
                        <p className="mt-1 text-xs text-ink-muted">{m.description}</p>
                        {m.dependsOn.length > 0 && (
                          <p className="mt-1 text-[11px] text-ink-faint">
                            {t("modules.requires")}:{" "}
                            {m.dependsOn
                              .map((d) => name(d.id) + (d.optional ? ` (${t("modules.optional")})` : ""))
                              .join(", ")}
                          </p>
                        )}
                      </div>
                      {!m.core && (
                        <label className="relative inline-flex cursor-pointer items-center">
                          <input
                            type="checkbox"
                            role="switch"
                            aria-label={`${name(m.id)}: ${t("modules.enabled")}`}
                            className="peer sr-only"
                            disabled={!admin || busy === m.id}
                            checked={m.enabled}
                            onChange={(e) => void toggle(m, e.target.checked)}
                          />
                          <span className="h-5 w-9 rounded-full bg-line transition peer-checked:bg-accent-600 peer-focus-visible:ring-2 peer-focus-visible:ring-accent-500 after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-4" />
                        </label>
                      )}
                    </div>
                    {m.enabled && m.settingsSchema && admin && (
                      <button
                        className="mt-2 text-xs text-accent-700 hover:underline dark:text-accent-300"
                        onClick={() => setSettings(m)}
                      >
                        {t("modules.settings")}
                      </button>
                    )}
                  </Card>
                ))}
            </div>
          </section>
        ))}
      </div>
      <p className="mt-4 text-xs text-ink-faint">{t("modules.dataKept")}</p>
      {settings && <SettingsDialog m={settings} onClose={() => setSettings(null)} />}
    </div>
  );
}

interface JsonSchemaProp {
  type?: string;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  description?: string;
  default?: unknown;
}

/** Minimal JSON-schema form: string/number/boolean/enum properties. */
function SettingsDialog({ m, onClose }: { m: ModuleInfo; onClose: () => void }) {
  const { t } = useTranslation();
  const api = useApi();
  const qc = useQueryClient();
  const props = (m.settingsSchema?.properties ?? {}) as Record<string, JsonSchemaProp>;
  const [v, setV] = useState<Record<string, unknown>>({ ...m.settings });
  const [err, setErr] = useState<unknown>(null);
  const save = async () => {
    try {
      await api.call("modules.updateSettings", { id: m.id, settings: v });
      await qc.invalidateQueries();
      onClose();
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`${m.displayName} — ${t("modules.settings")}`}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" onClick={() => void save()}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <ErrorBox error={err} />
      <div className="space-y-3">
        {Object.entries(props).map(([k, p]) => {
          const id = `ms-${k}`;
          const label = t(`settings.${m.id}.${k}`, { defaultValue: p.description ?? k });
          if (p.enum)
            return (
              <Field key={k} label={label} htmlFor={id}>
                <Select
                  id={id}
                  value={String(v[k] ?? p.default ?? "")}
                  onChange={(e) => setV({ ...v, [k]: e.target.value })}
                  options={p.enum.map((x) => ({ value: x, label: x }))}
                />
              </Field>
            );
          if (p.type === "boolean")
            return (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(v[k] ?? p.default)}
                  onChange={(e) => setV({ ...v, [k]: e.target.checked })}
                />{" "}
                {label}
              </label>
            );
          if (p.type === "number" || p.type === "integer")
            return (
              <Field key={k} label={label} htmlFor={id}>
                <Input
                  id={id}
                  type="number"
                  min={p.minimum}
                  max={p.maximum}
                  value={String(v[k] ?? p.default ?? "")}
                  onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })}
                />
              </Field>
            );
          if (p.type === "string")
            return (
              <Field key={k} label={label} htmlFor={id}>
                <Input
                  id={id}
                  value={String(v[k] ?? p.default ?? "")}
                  onChange={(e) => setV({ ...v, [k]: e.target.value })}
                />
              </Field>
            );
          return (
            <p key={k} className="text-xs text-ink-faint">
              {label}: {JSON.stringify(v[k] ?? p.default)}
            </p>
          );
        })}
      </div>
    </Modal>
  );
}

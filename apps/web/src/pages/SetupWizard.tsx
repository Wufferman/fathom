import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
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
  Textarea,
  cx,
  useApi,
  useModules,
  useOp,
} from "@fathom/ui";
import { useQueryClient } from "@tanstack/react-query";

interface PackInfo {
  urn: string;
  name: string;
  description?: string;
  copyright?: string | null;
  imported: boolean;
}
interface Template {
  id: string;
  name: string;
  description: string;
  frameworks: string[];
  modules: string[];
  defaultDepth: number;
}
interface Available {
  frameworks: PackInfo[];
  templates: Template[];
}
interface ConnectorInfo {
  id: string;
  name: string;
  kind: string;
}

const STEPS = ["org", "template", "frameworks", "modules", "depth", "qms"] as const;

export function SetupWizard() {
  const { t, i18n } = useTranslation();
  const api = useApi();
  const qc = useQueryClient();
  const [, navigate] = useLocation();
  const org = useOp<{ name: string | null; scopeStatement: string | null }>("org.get");
  const packs = useOp<Available>("packs.available");
  const modules = useModules();
  const connectors = useOp<ConnectorInfo[]>("connectors.list");
  const [step, setStep] = useState(0);
  const [orgName, setOrgName] = useState("");
  const [scope, setScope] = useState("");
  const [size, setSize] = useState("1-50");
  const [templateId, setTemplateId] = useState("iso27001-lean");
  const [frameworks, setFrameworks] = useState<string[]>([]);
  const [mods, setMods] = useState<string[]>([]);
  const [depth, setDepth] = useState(1);
  const [language, setLanguage] = useState(i18n.language.startsWith("da") ? "da" : "en");
  const [test, setTest] = useState<Record<string, { ok: boolean; message?: string }>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  useEffect(() => {
    if (org.data) {
      setOrgName((v) => v || org.data.name || "");
      setScope((v) => v || org.data.scopeStatement || "");
    }
  }, [org.data]);
  const template = useMemo(
    () => packs.data?.templates.find((x) => x.id === templateId),
    [packs.data, templateId],
  );
  const applyTemplate = (tpl: Template) => {
    setTemplateId(tpl.id);
    setFrameworks(tpl.frameworks);
    setMods(tpl.modules);
    setDepth(tpl.defaultDepth);
  };
  useEffect(() => {
    if (template && frameworks.length === 0) applyTemplate(template);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template]);

  if (!packs.data || !modules.data) return <Spinner />;
  const optional = modules.data.filter((m) => !m.core);
  const toggle = (list: string[], v: string) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  const valid = [orgName.trim().length > 0, !!templateId, frameworks.length > 0, true, true, true];

  const finish = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.call("setup.complete", {
        orgName: orgName.trim(),
        scopeStatement: scope || undefined,
        companySize: size,
        templateId,
        frameworks,
        modules: mods,
        defaultDepth: depth,
        language,
      });
      localStorage.setItem("fathom-lang", language);
      await i18n.changeLanguage(language);
      await qc.invalidateQueries();
      navigate("/");
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  const s = STEPS[step]!;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("setup.title")} subtitle={t("setup.subtitle")} />
      <ol className="mb-4 flex flex-wrap gap-2 text-xs" aria-label={t("setup.progress")}>
        {STEPS.map((x, i) => (
          <li
            key={x}
            aria-current={i === step ? "step" : undefined}
            className={cx(
              "rounded-full px-3 py-1",
              i === step
                ? "bg-accent-600 text-white"
                : i < step
                  ? "bg-accent-100 text-accent-800 dark:bg-accent-800/30 dark:text-accent-200"
                  : "bg-subtle text-ink-muted",
            )}
          >
            {i + 1}. {t(`setup.step.${x}`)}
          </li>
        ))}
      </ol>
      <Card>
        {s === "org" && (
          <div className="space-y-3">
            <Field label={t("setup.orgName")} htmlFor="on">
              <Input id="on" autoFocus value={orgName} onChange={(e) => setOrgName(e.target.value)} />
            </Field>
            <Field label={t("setup.scope")} help={t("setup.scopeHelp")} htmlFor="sc">
              <Textarea id="sc" rows={3} value={scope} onChange={(e) => setScope(e.target.value)} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("setup.size")} htmlFor="sz">
                <Select
                  id="sz"
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                  options={["1-50", "51-250", "251+"].map((v) => ({ value: v, label: v }))}
                />
              </Field>
              <Field label={t("setup.language")} htmlFor="lg">
                <Select
                  id="lg"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  options={[
                    { value: "en", label: "English" },
                    { value: "da", label: "Dansk" },
                  ]}
                />
              </Field>
            </div>
          </div>
        )}
        {s === "template" && (
          <div className="grid gap-3 sm:grid-cols-2" role="radiogroup">
            {packs.data.templates.map((tpl) => (
              <button
                key={tpl.id}
                role="radio"
                aria-checked={templateId === tpl.id}
                onClick={() => applyTemplate(tpl)}
                className={cx(
                  "rounded-lg border p-3 text-left",
                  templateId === tpl.id
                    ? "border-accent-600 ring-1 ring-accent-600"
                    : "border-line hover:bg-subtle",
                )}
              >
                <div className="font-medium">{tpl.name}</div>
                <div className="mt-1 text-xs text-ink-muted">{tpl.description}</div>
              </button>
            ))}
          </div>
        )}
        {s === "frameworks" && (
          <ul className="space-y-2">
            {packs.data.frameworks.map((p) => (
              <li key={p.urn}>
                <label className="flex items-start gap-3 rounded-md border border-line p-3 hover:bg-subtle">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={frameworks.includes(p.urn)}
                    onChange={() => setFrameworks(toggle(frameworks, p.urn))}
                  />
                  <span>
                    <span className="font-medium">{p.name}</span>{" "}
                    {p.imported && <Badge tone="green">{t("frameworks.imported")}</Badge>}
                    {p.description && <span className="block text-xs text-ink-muted">{p.description}</span>}
                    {p.copyright && <span className="block text-[11px] text-ink-faint">{p.copyright}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {s === "modules" && (
          <>
            <p className="mb-3 text-sm text-ink-muted">{t("setup.modulesHelp")}</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {optional.map((m) => (
                <li key={m.id}>
                  <label className="flex items-start gap-3 rounded-md border border-line p-3 hover:bg-subtle">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={mods.includes(m.id)}
                      onChange={() => setMods(toggle(mods, m.id))}
                    />
                    <span>
                      <span className="font-medium">
                        {t(`module.${m.id}`, { defaultValue: m.displayName })}
                      </span>
                      <span className="block text-xs text-ink-muted">{m.description}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
        {s === "depth" && (
          <div className="space-y-2" role="radiogroup">
            <p className="text-sm text-ink-muted">{t("setup.depthHelp")}</p>
            {[1, 2, 3].map((d) => (
              <button
                key={d}
                role="radio"
                aria-checked={depth === d}
                onClick={() => setDepth(d)}
                className={cx(
                  "block w-full rounded-md border p-3 text-left",
                  depth === d ? "border-accent-600 ring-1 ring-accent-600" : "border-line hover:bg-subtle",
                )}
              >
                <div className="font-medium">{t(`depth.${d}`)}</div>
                <div className="text-xs text-ink-muted">{t(`depthHelp.${d}`)}</div>
              </button>
            ))}
            <p className="text-xs text-ink-faint">{t("setup.depthLater")}</p>
          </div>
        )}
        {s === "qms" && (
          <div className="space-y-3">
            <p className="text-sm text-ink-muted">{t("setup.qmsHelp")}</p>
            {(connectors.data ?? []).length === 0 && <p className="text-sm">{t("setup.noConnectors")}</p>}
            {(connectors.data ?? []).map((c) => (
              <div key={c.id} className="flex items-center gap-3 rounded-md border border-line p-3">
                <div className="flex-1">
                  <div className="font-medium">{c.name}</div>
                  <div className="text-xs text-ink-muted">{c.kind}</div>
                </div>
                {test[c.id] && (
                  <Badge tone={test[c.id]!.ok ? "green" : "red"}>
                    {test[c.id]!.ok ? t("connectors.ok") : (test[c.id]!.message ?? t("connectors.failed"))}
                  </Badge>
                )}
                <Button
                  size="sm"
                  onClick={async () =>
                    setTest({ ...test, [c.id]: await api.call("connectors.test", { id: c.id }) })
                  }
                >
                  {t("connectors.test")}
                </Button>
              </div>
            ))}
          </div>
        )}
        <ErrorBox error={err} />
        <div className="mt-6 flex items-center justify-between">
          <Button disabled={step === 0} onClick={() => setStep(step - 1)}>
            {t("common.back")}
          </Button>
          {step < STEPS.length - 1 ? (
            <Button variant="primary" disabled={!valid[step]} onClick={() => setStep(step + 1)}>
              {t("common.next")}
            </Button>
          ) : (
            <Button variant="primary" disabled={busy || !valid.every(Boolean)} onClick={() => void finish()}>
              {busy ? t("setup.working") : t("setup.finish")}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}

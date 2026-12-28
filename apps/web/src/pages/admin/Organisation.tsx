import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  Card,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Spinner,
  Textarea,
  useCan,
  useMutateOp,
  useOp,
} from "@fathom/ui";

interface Org {
  name: string;
  scopeStatement: string | null;
  scopeBoundaries: { included?: string[]; excluded?: string[]; interfaces?: string[] } | null;
  settings: Record<string, unknown>;
}
const lines = (s: string) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);

export function Organisation() {
  const { t } = useTranslation();
  const can = useCan();
  const org = useOp<Org>("org.get");
  const save = useMutateOp("org.update", { onSuccess: () => setSaved(true) });
  const [v, setV] = useState({ name: "", scope: "", included: "", excluded: "", interfaces: "" });
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (org.data)
      setV({
        name: org.data.name ?? "",
        scope: org.data.scopeStatement ?? "",
        included: (org.data.scopeBoundaries?.included ?? []).join("\n"),
        excluded: (org.data.scopeBoundaries?.excluded ?? []).join("\n"),
        interfaces: (org.data.scopeBoundaries?.interfaces ?? []).join("\n"),
      });
  }, [org.data]);
  if (!org.data) return <Spinner />;
  const ro = !can("admin.org");
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => {
    setSaved(false);
    setV({ ...v, [k]: e.target.value });
  };
  return (
    <div className="max-w-3xl">
      <PageHeader title={t("nav.organisation")} subtitle={t("org.subtitle")} />
      <Card>
        <ErrorBox error={save.error} />
        <div className="space-y-3">
          <Field label={t("setup.orgName")} htmlFor="o1">
            <Input id="o1" disabled={ro} value={v.name} onChange={set("name")} />
          </Field>
          <Field label={t("setup.scope")} help={t("setup.scopeHelp")} htmlFor="o2">
            <Textarea id="o2" disabled={ro} rows={4} value={v.scope} onChange={set("scope")} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t("org.included")} help={t("org.onePerLine")} htmlFor="o3">
              <Textarea id="o3" disabled={ro} rows={5} value={v.included} onChange={set("included")} />
            </Field>
            <Field label={t("org.excluded")} help={t("org.onePerLine")} htmlFor="o4">
              <Textarea id="o4" disabled={ro} rows={5} value={v.excluded} onChange={set("excluded")} />
            </Field>
            <Field label={t("org.interfaces")} help={t("org.onePerLine")} htmlFor="o5">
              <Textarea id="o5" disabled={ro} rows={5} value={v.interfaces} onChange={set("interfaces")} />
            </Field>
          </div>
          {!ro && (
            <div className="flex items-center gap-3">
              <Button
                variant="primary"
                disabled={!v.name}
                onClick={() =>
                  save.mutate({
                    name: v.name,
                    scopeStatement: v.scope || null,
                    scopeBoundaries: {
                      included: lines(v.included),
                      excluded: lines(v.excluded),
                      interfaces: lines(v.interfaces),
                    },
                  })
                }
              >
                {t("common.save")}
              </Button>
              {saved && (
                <span role="status" className="text-sm text-emerald-700">
                  {t("common.saved")}
                </span>
              )}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

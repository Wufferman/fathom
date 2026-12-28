import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, Card, PageHeader, Spinner, useApi, useCan, useMutateOp, useOp } from "@fathom/ui";

interface C {
  id: string;
  name: string;
  kind: string;
  capabilities: string[];
}

export function Connectors() {
  const { t } = useTranslation();
  const api = useApi();
  const can = useCan();
  const list = useOp<C[]>("connectors.list");
  const [res, setRes] = useState<Record<string, { ok: boolean; message?: string; latencyMs?: number }>>({});
  const refresh = useMutateOp<{ updated: number }>("externalRefs.refresh");
  if (!list.data) return <Spinner />;
  return (
    <div>
      <PageHeader
        title={t("nav.connectors")}
        subtitle={t("connectors.subtitle")}
        actions={<Button onClick={() => refresh.mutate({})}>{t("documents.checkUpdates")}</Button>}
      />
      {refresh.data && (
        <p role="status" className="mb-3 text-sm">
          {t("connectors.refreshed", { count: refresh.data.updated })}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {list.data.map((c) => (
          <Card key={c.id}>
            <div className="flex items-start gap-3">
              <div className="flex-1">
                <div className="font-medium">{c.name}</div>
                <div className="text-xs text-ink-muted">
                  {c.kind} · <span className="font-mono">{c.id}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {c.capabilities.map((x) => (
                    <Badge key={x}>{x}</Badge>
                  ))}
                </div>
              </div>
              {can("admin.connectors") && (
                <Button
                  size="sm"
                  onClick={async () =>
                    setRes({ ...res, [c.id]: await api.call("connectors.test", { id: c.id }) })
                  }
                >
                  {t("connectors.test")}
                </Button>
              )}
            </div>
            {res[c.id] && (
              <p
                role="status"
                className={`mt-2 text-sm ${res[c.id]!.ok ? "text-emerald-700" : "text-red-700"}`}
              >
                {res[c.id]!.ok ? t("connectors.ok") : t("connectors.failed")}
                {res[c.id]!.message && ` — ${res[c.id]!.message}`}
              </p>
            )}
          </Card>
        ))}
      </div>
      {list.data.length === 0 && <p className="text-sm text-ink-muted">{t("setup.noConnectors")}</p>}
      <Card className="mt-4" title={t("connectors.howTo")}>
        <p className="text-sm text-ink-muted">{t("connectors.howToText")}</p>
        <pre className="mt-2 overflow-auto rounded bg-subtle p-2 text-xs">{`GATEWAY_URL=http://connector-gateway:8090
GATEWAY_TOKEN=…           # shared bearer token
GATEWAY_HMAC_SECRET=…     # optional request signing
GATEWAY_ALLOWED_HOSTS=connector-gateway`}</pre>
      </Card>
    </div>
  );
}

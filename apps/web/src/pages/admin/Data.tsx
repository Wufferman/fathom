import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card, ErrorBox, PageHeader, useApi } from "@fathom/ui";
import { downloadBlob } from "../DemoBanner";
import type { LocalApiClient } from "../../runtime/local";

export function DataAdmin() {
  const { t } = useTranslation();
  const api = useApi();
  const file = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState<unknown>(null);
  const exportJson = async () => {
    setErr(null);
    try {
      const data = await api.call("backup.export", {});
      downloadBlob(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
        `fathom-backup-${new Date().toISOString().slice(0, 10)}.json`,
      );
    } catch (e) {
      setErr(e);
    }
  };
  const importJson = async (f: File) => {
    if (!confirm(t("data.importConfirm"))) return;
    try {
      await api.call("backup.import", JSON.parse(await f.text()) as Record<string, unknown>);
      await (api as LocalApiClient).storage.persistNow();
      location.reload();
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader title={t("nav.data")} />
      <ErrorBox error={err} />
      <Card title={t("data.export")}>
        <p className="mb-2 text-sm text-ink-muted">{t("data.exportHelp")}</p>
        <Button onClick={() => void exportJson()}>{t("data.exportJson")}</Button>
      </Card>
      {api.runtime === "local" ? (
        <Card title={t("data.import")}>
          <p className="mb-2 text-sm text-ink-muted">{t("data.importHelp")}</p>
          <input
            ref={file}
            type="file"
            accept="application/json"
            hidden
            onChange={(e) => e.target.files?.[0] && void importJson(e.target.files[0])}
          />
          <Button onClick={() => file.current?.click()}>{t("data.importJson")}</Button>
        </Card>
      ) : (
        <Card title={t("data.serverBackup")}>
          <p className="text-sm text-ink-muted">{t("data.serverBackupHelp")}</p>
          <pre className="mt-2 overflow-auto rounded bg-subtle p-2 text-xs">{`docker compose exec fathom-postgres node dist/cli.js verify-audit
pg_dump / mysqldump / sqlite3 .backup  # database-native backups`}</pre>
        </Card>
      )}
    </div>
  );
}

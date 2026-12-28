import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { useApi, useMe, useUsers } from "@fathom/ui";
import type { LocalApiClient } from "../runtime/local";

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DemoBanner() {
  const { t } = useTranslation();
  const api = useApi() as LocalApiClient;
  const qc = useQueryClient();
  const me = useMe().data;
  const users = useUsers().data ?? [];
  const file = useRef<HTMLInputElement>(null);
  const reset = async () => {
    if (!confirm(t("demo.resetConfirm"))) return;
    await api.reset();
    location.hash = "#/";
    location.reload();
  };
  const exportJson = async () => {
    const data = await api.call("backup.export", {});
    downloadBlob(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      `fathom-demo-${new Date().toISOString().slice(0, 10)}.json`,
    );
  };
  const importJson = async (f: File) => {
    await api.call("backup.import", JSON.parse(await f.text()) as Record<string, unknown>);
    await api.storage.persistNow();
    location.reload();
  };
  return (
    <div
      role="region"
      aria-label={t("demo.region")}
      className="no-print flex flex-wrap items-center gap-x-4 gap-y-1 bg-amber-100 px-4 py-1.5 text-xs text-amber-950 dark:bg-amber-900 dark:text-amber-50"
    >
      <strong>{t("demo.banner")}</strong>
      <label className="flex items-center gap-1">
        {t("demo.viewAs")}
        <select
          value={me?.id ?? ""}
          onChange={async (e) => {
            await api.switchUser(e.target.value);
            await qc.invalidateQueries();
          }}
          className="rounded border border-amber-300 bg-white/70 px-1 py-0.5 dark:bg-amber-950"
        >
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.displayName} ({u.roles.join(", ")})
            </option>
          ))}
        </select>
      </label>
      <span className="flex-1" />
      <button onClick={exportJson} className="underline">
        {t("demo.export")}
      </button>
      <button onClick={() => file.current?.click()} className="underline">
        {t("demo.import")}
      </button>
      <input
        ref={file}
        type="file"
        accept="application/json"
        hidden
        onChange={(e) => e.target.files?.[0] && void importJson(e.target.files[0])}
      />
      <button
        onClick={reset}
        className="rounded bg-amber-900 px-2 py-0.5 font-medium text-white dark:bg-amber-200 dark:text-amber-950"
      >
        {t("demo.reset")}
      </button>
    </div>
  );
}

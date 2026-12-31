import { readConfig } from "./config.js";
import { buildApp } from "./app.js";
import { copySqlite, nightlyBackups } from "./backup.js";
import { createRuntime } from "./runtime.js";
import { refreshExternalRefs } from "@fathom/core";

const cfg = readConfig();
const rt = await createRuntime(cfg);
// Every night a copy of the SQLite file; other databases have backups of their own (pg_dump, mysqldump).
const file = cfg.dbUrl.startsWith("sqlite:") ? cfg.dbUrl.slice("sqlite:".length) : "";
const backups =
  file && file !== ":memory:"
    ? nightlyBackups({
        ...cfg.backups,
        name: "fathom",
        extension: "db",
        write: (to) => copySqlite(file, to),
        log: (m) => app.log.info(m),
      })
    : null;
const app = await buildApp(rt.kernel, cfg, { logger: true, backupFailure: () => backups?.failure() ?? null });
backups?.start();
await app.listen({ port: cfg.port, host: cfg.host });

// Fallback change detection when no gateway webhook is configured: poll document refs.
setInterval(() => {
  void refreshExternalRefs(rt.kernel.context(rt.kernel.store, null)).catch((e) => app.log.warn(e));
}, cfg.refreshIntervalSec * 1000).unref();

for (const sig of ["SIGINT", "SIGTERM"])
  process.on(sig, () => {
    void app
      .close()
      .then(() => rt.close())
      .then(() => process.exit(0));
  });

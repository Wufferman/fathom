import { readConfig } from "./config.js";
import { buildApp } from "./app.js";
import { createRuntime } from "./runtime.js";
import { refreshExternalRefs } from "@fathom/core";

const cfg = readConfig();
const rt = await createRuntime(cfg);
const app = await buildApp(rt.kernel, cfg, { logger: true });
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

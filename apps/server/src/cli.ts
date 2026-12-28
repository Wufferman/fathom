import { verifyAuditChain } from "@fathom/core";
import { readConfig } from "./config.js";
import { createRuntime } from "./runtime.js";

const [cmd] = process.argv.slice(2);
const cfg = { ...readConfig(), seedDemo: false, gatewayUrl: null };
const rt = await createRuntime(cfg, () => undefined);
try {
  if (cmd === "verify-audit") {
    const r = await verifyAuditChain(rt.kernel.store);
    console.log(
      r.ok
        ? `Audit chain OK (${r.entries} entries)`
        : `Audit chain BROKEN at seq ${r.firstBrokenSeq}: ${r.reason}`,
    );
    process.exitCode = r.ok ? 0 : 2;
  } else if (cmd === "migrate") {
    console.log("Migrations applied.");
  } else {
    console.log("Usage: fathom <verify-audit|migrate>");
    process.exitCode = 1;
  }
} finally {
  await rt.close();
}

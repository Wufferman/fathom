import { buildGateway } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const { app, poll } = await buildGateway({ config, logger: true });
const port = Number(process.env.PORT ?? 8090);
await app.listen({ host: "0.0.0.0", port });
const interval = Math.min(...config.connectors.map((c) => c.pollIntervalSec)) * 1000;
await poll(); // establish baseline
setInterval(() => void poll(), interval).unref();
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => void app.close().then(() => process.exit(0)));

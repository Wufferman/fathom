export interface ServerConfig {
  dbUrl: string;
  port: number;
  host: string;
  autoMigrate: boolean;
  seedDemo: boolean;
  staticDir: string | null;
  cookieSecure: boolean;
  gatewayUrl: string | null;
  gatewayToken: string | null;
  gatewayHmacSecret: string | null;
  webhookSecret: string | null;
  demoConnector: boolean;
  refreshIntervalSec: number;
  trustProxy: boolean;
}

export function readConfig(env = process.env): ServerConfig {
  const bool = (v: string | undefined, d: boolean) => (v === undefined ? d : ["1", "true", "yes"].includes(v.toLowerCase()));
  const gatewayUrl = env.GATEWAY_URL ?? null;
  if (gatewayUrl) {
    const allowed = (env.GATEWAY_ALLOWED_HOSTS ?? new URL(gatewayUrl).hostname).split(",").map((s) => s.trim());
    if (!allowed.includes(new URL(gatewayUrl).hostname)) throw new Error("GATEWAY_URL host is not in GATEWAY_ALLOWED_HOSTS");
  }
  return {
    dbUrl: env.DB_URL ?? "sqlite:./.data/kestrel.db",
    port: Number(env.PORT ?? 8080),
    host: env.HOST ?? "0.0.0.0",
    autoMigrate: bool(env.AUTO_MIGRATE, true),
    seedDemo: bool(env.SEED_DEMO, false),
    staticDir: env.STATIC_DIR ?? null,
    cookieSecure: bool(env.COOKIE_SECURE, env.NODE_ENV === "production"),
    gatewayUrl,
    gatewayToken: env.GATEWAY_TOKEN ?? null,
    gatewayHmacSecret: env.GATEWAY_HMAC_SECRET ?? null,
    webhookSecret: env.WEBHOOK_SECRET ?? null,
    demoConnector: bool(env.DEMO_CONNECTOR, false),
    refreshIntervalSec: Number(env.REFRESH_INTERVAL_SEC ?? 900),
    trustProxy: bool(env.TRUST_PROXY, false),
  };
}

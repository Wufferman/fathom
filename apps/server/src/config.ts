import { parseRoleMap, ROLES, type Role } from "@kestrel/core";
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
  /** "osv" (OSV.dev + CISA KEV), "demo" (offline sample) or "off". */
  vulnFeed: "osv" | "demo" | "off";
  vulnCheckIntervalSec: number;
  /** External URL of this installation, e.g. https://isms.example.com (needed for OIDC redirects). */
  publicUrl: string | null;
  oidc: OidcConfig | null;
}

export interface OidcConfig {
  issuer: string;
  clientId: string;
  clientSecret: string | null;
  scopes: string;
  label: string;
  autoProvision: boolean;
  defaultRoles: Role[];
  roleClaim: string | null;
  roleMap: Record<string, Role[]>;
  allowedDomains: string[];
  /** Plain-HTTP issuer, accepted only for localhost (development and tests). */
  allowInsecureHttp: boolean;
}

function readOidc(env: NodeJS.ProcessEnv, publicUrl: string | null, bool: (v: string | undefined, d: boolean) => boolean): OidcConfig | null {
  if (!env.OIDC_ISSUER) return null;
  if (!env.OIDC_CLIENT_ID) throw new Error("OIDC_ISSUER is set but OIDC_CLIENT_ID is missing");
  if (!publicUrl) throw new Error("OIDC needs PUBLIC_URL (the external URL users open, e.g. https://isms.example.com)");
  const issuer = new URL(env.OIDC_ISSUER);
  const allowInsecureHttp = bool(env.OIDC_ALLOW_INSECURE_HTTP, false);
  if (issuer.protocol !== "https:" && !(allowInsecureHttp && ["localhost", "127.0.0.1", "[::1]"].includes(issuer.hostname)))
    throw new Error("OIDC_ISSUER must use https");
  const defaultRole = (env.OIDC_DEFAULT_ROLE ?? "viewer") as Role;
  if (!ROLES.includes(defaultRole)) throw new Error(`OIDC_DEFAULT_ROLE must be one of ${ROLES.join(", ")}`);
  return {
    issuer: env.OIDC_ISSUER,
    clientId: env.OIDC_CLIENT_ID,
    clientSecret: env.OIDC_CLIENT_SECRET ?? null,
    scopes: env.OIDC_SCOPES ?? "openid email profile",
    label: env.OIDC_LABEL ?? "Single sign-on",
    autoProvision: bool(env.OIDC_AUTO_PROVISION, false),
    defaultRoles: [defaultRole],
    roleClaim: env.OIDC_ROLE_CLAIM ?? null,
    roleMap: parseRoleMap(env.OIDC_ROLE_MAP),
    allowedDomains: (env.OIDC_ALLOWED_DOMAINS ?? "").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean),
    allowInsecureHttp,
  };
}

export function readConfig(env = process.env): ServerConfig {
  const bool = (v: string | undefined, d: boolean) => (v === undefined ? d : ["1", "true", "yes"].includes(v.toLowerCase()));
  const gatewayUrl = env.GATEWAY_URL ?? null;
  if (gatewayUrl) {
    const allowed = (env.GATEWAY_ALLOWED_HOSTS ?? new URL(gatewayUrl).hostname).split(",").map((s) => s.trim());
    if (!allowed.includes(new URL(gatewayUrl).hostname)) throw new Error("GATEWAY_URL host is not in GATEWAY_ALLOWED_HOSTS");
  }
  const publicUrl = env.PUBLIC_URL ? env.PUBLIC_URL.replace(/\/+$/, "") : null;
  if (publicUrl && !/^https?:\/\//.test(publicUrl)) throw new Error("PUBLIC_URL must start with http:// or https://");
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
    vulnFeed: (["osv", "demo", "off"] as const).find((v) => v === (env.VULN_FEED ?? "osv")) ?? "off",
    vulnCheckIntervalSec: Math.max(3600, Number(env.VULN_CHECK_INTERVAL_SEC ?? 86400)),
    publicUrl,
    oidc: readOidc(env, publicUrl, bool),
  };
}

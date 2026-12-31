import { readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import {
  brandingInputSchema,
  logoSchema,
  parseRoleMap,
  ROLES,
  type BrandingDefaults,
  type Role,
} from "@fathom/core";
import { atriumSettings, oidcIssuer, type AtriumSettings } from "@atrium/sdk";
import { backupSettings, type BackupSettings } from "./backup.js";
import { mailServer } from "./mail.js";
import { webhookFormatFor, type NotifyConfig } from "./notify.js";
import { trustProxy } from "./web.js";
export interface ServerConfig {
  /** Nightly copies of a SQLite database (BACKUP_HOUR, BACKUP_KEEP, BACKUP_DIR). */
  backups: BackupSettings;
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
  trustProxy: boolean | string;
  /** "osv" (OSV.dev + CISA KEV), "demo" (offline sample) or "off". */
  vulnFeed: "osv" | "demo" | "off";
  vulnCheckIntervalSec: number;
  /** Also check server products identified by CPE against the NVD (VULN_NVD, default on with "osv"). */
  vulnNvd: boolean;
  nvdApiKey: string | null;
  /** An archlens server to take the software inventory from (ARCHLENS_*); null when not used. */
  archlens: { url: string; token: string | null; landscapes: string[] } | null;
  /** Encrypts the mail password an administrator saves (SECRET_KEY); it is stored as it is when unset. */
  secretKey: string | null;
  /** Where notifications go (NOTIFY_*, SMTP_URL). */
  notify: NotifyConfig;
  /** External URL of this installation, e.g. https://isms.example.com (needed for OIDC redirects). */
  publicUrl: string | null;
  oidc: OidcConfig | null;
  /** Installation-wide branding defaults (BRAND_*); administrators can override them unless BRAND_LOCKED=true. */
  branding: BrandingDefaults;
  /** The parent application Fathom is part of (ATRIUM_URL, ATRIUM_CONNECT_TOKEN, ATRIUM_CLIENT_SECRET); off when unset. */
  atrium: AtriumSettings;
}

const LOGO_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

function logoFromFile(file: string | undefined, variable: string): string | undefined {
  if (!file) return undefined;
  const type = LOGO_TYPES[extname(file).toLowerCase()];
  if (!type) throw new Error(`${variable} must be a .png, .svg, .jpg or .webp file`);
  const url = `data:${type};base64,${readFileSync(file).toString("base64")}`;
  const ok = logoSchema.safeParse(url);
  if (!ok.success) throw new Error(`${variable}: ${ok.error.issues[0]?.message}`);
  return url;
}

function readBranding(
  env: NodeJS.ProcessEnv,
  bool: (v: string | undefined, d: boolean) => boolean,
): BrandingDefaults {
  const b: BrandingDefaults = {
    name: env.BRAND_NAME,
    tagline: env.BRAND_TAGLINE,
    accent: env.BRAND_ACCENT,
    logo: logoFromFile(env.BRAND_LOGO_FILE, "BRAND_LOGO_FILE"),
    logoDark: logoFromFile(env.BRAND_LOGO_DARK_FILE, "BRAND_LOGO_DARK_FILE"),
    hidePoweredBy:
      env.BRAND_HIDE_POWERED_BY === undefined ? undefined : bool(env.BRAND_HIDE_POWERED_BY, false),
    locked: bool(env.BRAND_LOCKED, false),
  };
  const check = brandingInputSchema
    .partial()
    .safeParse(Object.fromEntries(Object.entries(b).filter(([k, v]) => v !== undefined && k !== "locked")));
  if (!check.success)
    throw new Error(
      `Invalid BRAND_* setting: ${check.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
    );
  return b;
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
  /** How the client authenticates at the token endpoint (OIDC_TOKEN_AUTH): client_secret_post (default) or client_secret_basic. */
  tokenAuth: "client_secret_post" | "client_secret_basic";
}

function readOidc(
  env: NodeJS.ProcessEnv,
  publicUrl: string | null,
  bool: (v: string | undefined, d: boolean) => boolean,
  atrium: AtriumSettings,
): OidcConfig | null {
  if (!env.OIDC_ISSUER)
    return atrium.enabled && atrium.clientSecret ? atriumOidc(env, publicUrl, bool, atrium) : null;
  if (!env.OIDC_CLIENT_ID) throw new Error("OIDC_ISSUER is set but OIDC_CLIENT_ID is missing");
  if (!publicUrl)
    throw new Error("OIDC needs PUBLIC_URL (the external URL users open, e.g. https://isms.example.com)");
  const issuer = new URL(env.OIDC_ISSUER);
  const allowInsecureHttp = bool(env.OIDC_ALLOW_INSECURE_HTTP, false);
  if (
    issuer.protocol !== "https:" &&
    !(allowInsecureHttp && ["localhost", "127.0.0.1", "[::1]"].includes(issuer.hostname))
  )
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
    allowedDomains: (env.OIDC_ALLOWED_DOMAINS ?? "")
      .split(",")
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
    allowInsecureHttp,
    tokenAuth: env.OIDC_TOKEN_AUTH === "client_secret_basic" ? "client_secret_basic" : "client_secret_post",
  };
}

/**
 * Sign-in through Atrium, when Fathom is connected to one and no other OIDC_ISSUER is set: the client id is "fathom",
 * the secret follows from ATRIUM_CONNECT_TOKEN (or is ATRIUM_CLIENT_SECRET), and Atrium sends the person's Fathom roles in "roles".
 * OIDC_AUTO_PROVISION (default true here), OIDC_DEFAULT_ROLE and OIDC_ALLOWED_DOMAINS still apply.
 */
function atriumOidc(
  env: NodeJS.ProcessEnv,
  publicUrl: string | null,
  bool: (v: string | undefined, d: boolean) => boolean,
  atrium: AtriumSettings,
): OidcConfig {
  if (!publicUrl)
    throw new Error(
      "Sign-in through Atrium needs PUBLIC_URL (the URL Fathom is reached at, which Atrium redirects back to)",
    );
  const defaultRole = (env.OIDC_DEFAULT_ROLE ?? "viewer") as Role;
  if (!ROLES.includes(defaultRole)) throw new Error(`OIDC_DEFAULT_ROLE must be one of ${ROLES.join(", ")}`);
  return {
    issuer: oidcIssuer(atrium)!,
    clientId: "fathom",
    clientSecret: atrium.clientSecret!,
    scopes: "openid email profile roles",
    label: env.OIDC_LABEL ?? "Sign in with Atrium",
    autoProvision: bool(env.OIDC_AUTO_PROVISION, true),
    defaultRoles: [defaultRole],
    roleClaim: "roles",
    // Atrium sends Fathom's own role ids.
    roleMap: Object.fromEntries(ROLES.map((r) => [r, [r]])),
    allowedDomains: (env.OIDC_ALLOWED_DOMAINS ?? "")
      .split(",")
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
    // atriumSettings accepts plain http only for localhost and *.localhost.
    allowInsecureHttp: atrium.url!.protocol === "http:",
    tokenAuth: "client_secret_basic",
  };
}

export function readConfig(env = process.env): ServerConfig {
  const bool = (v: string | undefined, d: boolean) =>
    v === undefined ? d : ["1", "true", "yes"].includes(v.toLowerCase());
  const gatewayUrl = env.GATEWAY_URL ?? null;
  if (gatewayUrl) {
    const allowed = (env.GATEWAY_ALLOWED_HOSTS ?? new URL(gatewayUrl).hostname)
      .split(",")
      .map((s) => s.trim());
    if (!allowed.includes(new URL(gatewayUrl).hostname))
      throw new Error("GATEWAY_URL host is not in GATEWAY_ALLOWED_HOSTS");
  }
  const dbUrl = env.DB_URL ?? "sqlite:./.data/fathom.db";
  const publicUrl = env.PUBLIC_URL ? env.PUBLIC_URL.replace(/\/+$/, "") : null;
  const atrium = atriumSettings(env);
  if (publicUrl && !/^https?:\/\//.test(publicUrl))
    throw new Error("PUBLIC_URL must start with http:// or https://");
  return {
    dbUrl,
    backups: backupSettings(
      env,
      "",
      dbUrl.startsWith("sqlite:") ? join(dirname(dbUrl.slice("sqlite:".length)), "backups") : "backups",
    ),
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
    trustProxy: trustProxy(env.TRUST_PROXY),
    vulnFeed: (["osv", "demo", "off"] as const).find((v) => v === (env.VULN_FEED ?? "osv")) ?? "off",
    vulnCheckIntervalSec: Math.max(3600, Number(env.VULN_CHECK_INTERVAL_SEC ?? 86400)),
    vulnNvd: bool(env.VULN_NVD, true),
    nvdApiKey: env.NVD_API_KEY || null,
    archlens: readArchlens(env, bool),
    secretKey: readSecretKey(env),
    notify: readNotify(env),
    publicUrl,
    oidc: readOidc(env, publicUrl, bool, atrium),
    branding: readBranding(env, bool),
    atrium,
  };
}

const list = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

function readArchlens(
  env: NodeJS.ProcessEnv,
  bool: (v: string | undefined, d: boolean) => boolean,
): ServerConfig["archlens"] {
  if (!env.ARCHLENS_URL) return null;
  let u: URL;
  try {
    u = new URL(env.ARCHLENS_URL);
  } catch {
    throw new Error("ARCHLENS_URL must be a URL, e.g. https://archlens.example.com");
  }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && bool(env.ARCHLENS_ALLOW_HTTP, false)))
    throw new Error(
      "ARCHLENS_URL must use https (set ARCHLENS_ALLOW_HTTP=true for a private network, e.g. a compose service)",
    );
  return {
    url: env.ARCHLENS_URL.replace(/\/+$/, ""),
    token: env.ARCHLENS_TOKEN || null,
    landscapes: list(env.ARCHLENS_LANDSCAPES),
  };
}

function readSecretKey(env: NodeJS.ProcessEnv): string | null {
  const key = env.SECRET_KEY || null;
  if (key && key.length < 32)
    throw new Error("SECRET_KEY needs at least 32 characters, such as from: openssl rand -hex 32");
  return key;
}

function readNotify(env: NodeJS.ProcessEnv): NotifyConfig {
  const webhookUrl = env.NOTIFY_WEBHOOK_URL || null;
  if (webhookUrl && !/^https:\/\//.test(webhookUrl)) throw new Error("NOTIFY_WEBHOOK_URL must use https");
  const smtpUrl = env.SMTP_URL || null;
  if (smtpUrl && !/^smtps?:\/\//.test(smtpUrl))
    throw new Error("SMTP_URL must look like smtp://user:password@host:587 or smtps://…:465");
  const emailFrom = env.NOTIFY_EMAIL_FROM || null;
  if (smtpUrl && !emailFrom) throw new Error("SMTP_URL needs NOTIFY_EMAIL_FROM (the sender address)");
  return {
    webhookUrl,
    webhookFormat: webhookUrl ? webhookFormatFor(webhookUrl, env.NOTIFY_WEBHOOK_FORMAT) : "generic",
    mail: smtpUrl ? { ...mailServer(smtpUrl), from: emailFrom!, notifyTo: list(env.NOTIFY_EMAIL_TO) } : null,
  };
}

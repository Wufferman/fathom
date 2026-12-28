import { readFileSync } from "node:fs";
import { z } from "zod";

const connectorSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("seeddms"),
    id: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string().optional(),
    baseUrl: z.string().url(),
    auth: z.discriminatedUnion("mode", [
      z.object({ mode: z.literal("session"), user: z.string(), passwordEnv: z.string() }),
      z.object({ mode: z.literal("apikey"), header: z.string(), valueEnv: z.string() }),
    ]),
    rootFolderIds: z.array(z.string()).optional(),
    uiBaseUrl: z.string().url().optional(),
    pollIntervalSec: z.number().int().min(30).default(300),
  }),
  z.object({
    kind: z.literal("seeddms-mock"),
    id: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string().optional(),
    rootFolderIds: z.array(z.string()).optional(),
    pollIntervalSec: z.number().int().min(5).default(60),
  }),
]);

export const gatewayConfigSchema = z.object({
  /** Bearer tokens accepted from ISMS instances (read from env vars named here). */
  tokenEnvs: z.array(z.string()).default(["GATEWAY_TOKEN"]),
  hmacSecretEnv: z.string().optional(),
  connectors: z.array(connectorSchema),
  ismsWebhook: z.object({ url: z.string().url(), secretEnv: z.string() }).optional(),
  gotenbergUrl: z.string().url().optional(),
  cache: z
    .object({
      dir: z.string().default("/tmp/fathom-gateway-cache"),
      maxBytes: z.number().default(512 * 1024 * 1024),
      metadataTtlSec: z.number().default(60),
    })
    .default({ dir: "/tmp/fathom-gateway-cache", maxBytes: 512 * 1024 * 1024, metadataTtlSec: 60 }),
});

export type GatewayConfig = z.infer<typeof gatewayConfigSchema>;
export type ConnectorConfig = z.infer<typeof connectorSchema>;

export function loadConfig(env = process.env): GatewayConfig {
  const file = env.GATEWAY_CONFIG;
  const raw = file
    ? JSON.parse(readFileSync(file, "utf8"))
    : JSON.parse(
        env.GATEWAY_CONFIG_JSON ??
          '{"connectors":[{"kind":"seeddms-mock","id":"seeddms-mock","name":"SeedDMS (mock)"}]}',
      );
  return gatewayConfigSchema.parse(raw);
}

export function requireEnv(name: string, env = process.env): string {
  const v = env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

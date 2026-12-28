import type { FastifyInstance, FastifyReply } from "fastify";
import * as oidc from "openid-client";
import { AppError, oidcSignIn, type Kernel, type OidcPolicy } from "@fathom/core";
import type { ServerConfig } from "./config.js";

const FLOW_COOKIE = "fathom_oidc";
const FLOW_PATH = "/api/auth/oidc";

interface Flow {
  state: string;
  nonce: string;
  verifier: string;
}

/**
 * OpenID Connect sign-in (authorization code flow with PKCE, state and nonce).
 * The flow values live in a short-lived httpOnly cookie scoped to the callback path; the ID token is
 * validated by openid-client (signature via the issuer's JWKS, iss, aud, exp, nonce).
 */
export function registerOidc(
  app: FastifyInstance,
  kernel: Kernel,
  cfg: ServerConfig,
  startSession: (reply: FastifyReply, token: string) => void,
) {
  const o = cfg.oidc;
  app.get("/api/auth/providers", async () => ({
    password: true,
    oidc: o ? { label: o.label, loginUrl: `${FLOW_PATH}/login` } : null,
  }));
  if (!o) return;

  const redirectUri = `${cfg.publicUrl}${FLOW_PATH}/callback`;
  const policy: OidcPolicy = {
    issuer: o.issuer,
    autoProvision: o.autoProvision,
    defaultRoles: o.defaultRoles,
    roleClaim: o.roleClaim ?? undefined,
    roleMap: o.roleMap,
    allowedDomains: o.allowedDomains,
  };
  let configuration: Promise<oidc.Configuration> | null = null;
  const getConfiguration = () => {
    configuration ??= oidc
      .discovery(
        new URL(o.issuer),
        o.clientId,
        o.clientSecret ?? undefined,
        !o.clientSecret
          ? oidc.None()
          : o.tokenAuth === "client_secret_basic"
            ? oidc.ClientSecretBasic(o.clientSecret)
            : undefined,
        o.allowInsecureHttp ? { execute: [oidc.allowInsecureRequests] } : undefined,
      )
      .catch((e: unknown) => {
        configuration = null; // retry discovery on the next attempt
        throw e;
      });
    return configuration;
  };
  const flowCookie = { httpOnly: true, secure: cfg.cookieSecure, sameSite: "lax" as const, path: FLOW_PATH };
  const fail = async (reply: FastifyReply, code: string, detail?: string) => {
    await kernel.store.transaction((tx) =>
      kernel
        .context(tx, null)
        .audit("auth.login_failed", "user", null, {
          method: "oidc",
          reason: code,
          detail: detail?.slice(0, 200),
        }),
    );
    return reply.redirect(`${cfg.publicUrl}/?sso_error=${encodeURIComponent(code)}`, 302);
  };

  app.get(
    `${FLOW_PATH}/login`,
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (req, reply) => {
      let config: oidc.Configuration;
      try {
        config = await getConfiguration();
      } catch (e) {
        req.log.error(e);
        return fail(reply, "sso_unavailable", (e as Error).message);
      }
      const flow: Flow = {
        state: oidc.randomState(),
        nonce: oidc.randomNonce(),
        verifier: oidc.randomPKCECodeVerifier(),
      };
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: redirectUri,
        scope: o.scopes,
        response_type: "code",
        state: flow.state,
        nonce: flow.nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier),
        code_challenge_method: "S256",
      });
      reply.setCookie(FLOW_COOKIE, Buffer.from(JSON.stringify(flow)).toString("base64url"), {
        ...flowCookie,
        maxAge: 600,
      });
      return reply.redirect(url.href, 302);
    },
  );

  app.get(
    `${FLOW_PATH}/callback`,
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const raw = req.cookies[FLOW_COOKIE];
      reply.clearCookie(FLOW_COOKIE, flowCookie);
      let flow: Flow;
      try {
        flow = JSON.parse(Buffer.from(raw ?? "", "base64url").toString("utf8")) as Flow;
        if (!flow.state || !flow.nonce || !flow.verifier) throw new Error("incomplete");
      } catch {
        return fail(reply, "sso_flow_expired");
      }
      const query = (req.query ?? {}) as Record<string, string>;
      if (query.error) return fail(reply, "sso_denied", `${query.error}: ${query.error_description ?? ""}`);
      // Build the callback URL from configuration, never from the Host header.
      const current = new URL(redirectUri);
      for (const [k, v] of Object.entries(query)) current.searchParams.set(k, String(v));
      try {
        const config = await getConfiguration();
        const tokens = await oidc.authorizationCodeGrant(config, current, {
          pkceCodeVerifier: flow.verifier,
          expectedState: flow.state,
          expectedNonce: flow.nonce,
          idTokenExpected: true,
        });
        let claims = tokens.claims() as oidc.IDToken & Record<string, unknown>;
        if (claims.email === undefined && tokens.access_token) {
          const info = await oidc.fetchUserInfo(config, tokens.access_token, claims.sub);
          claims = { ...info, ...claims, email: info.email, email_verified: info.email_verified };
        }
        const session = await kernel.store.transaction((tx) =>
          oidcSignIn(kernel.context(tx, null), claims, policy),
        );
        startSession(reply, session.token);
        return reply.redirect(`${cfg.publicUrl}/`, 302);
      } catch (e) {
        if (e instanceof AppError) return fail(reply, e.code);
        req.log.warn(e);
        return fail(reply, "sso_invalid_response", (e as Error).message);
      }
    },
  );
}

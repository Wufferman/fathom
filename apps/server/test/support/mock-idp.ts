/**
 * Minimal OpenID provider for tests: discovery, authorize (auto-consent as the configured user), token with PKCE and
 * client authentication checks, JWKS. Not for production use.
 * Run standalone: MOCK_IDP_PORT=4176 tsx test/support/mock-idp.ts (POST /_next with a user JSON to choose who signs in).
 */
import { createHash, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import Fastify from "fastify";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

export interface IdpUser {
  sub: string;
  email: string;
  email_verified: boolean;
  name: string;
  groups?: string[];
}

export async function startMockIdp(
  opts: { port?: number; clientId?: string; clientSecret?: string; host?: string } = {},
) {
  const clientId = opts.clientId ?? "fathom";
  const clientSecret = opts.clientSecret ?? "s3cret";
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  const idp = Fastify();
  idp.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string" },
    async (_req: unknown, body: string | Buffer) => Object.fromEntries(new URLSearchParams(String(body))),
  );
  const codes = new Map<string, { nonce: string; challenge: string; redirect: string; user: IdpUser }>();
  const state = {
    next: {
      sub: "u-default",
      email: "sso.user@demo.example",
      email_verified: true,
      name: "SSO User",
    } as IdpUser,
    nonceOverride: null as string | null,
  };
  let base = "";
  idp.get("/.well-known/openid-configuration", async () => ({
    issuer: base,
    authorization_endpoint: `${base}/authorize`,
    token_endpoint: `${base}/token`,
    jwks_uri: `${base}/jwks`,
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
  }));
  idp.get("/jwks", async () => ({ keys: [jwk] }));
  idp.post("/_next", async (req) => {
    state.next = req.body as IdpUser;
    return { ok: true };
  });
  idp.get("/authorize", async (req, reply) => {
    const q = req.query as Record<string, string>;
    if (q.client_id !== clientId) return reply.code(400).send("unknown client");
    const code = randomUUID();
    codes.set(code, {
      nonce: q.nonce!,
      challenge: q.code_challenge!,
      redirect: q.redirect_uri!,
      user: state.next,
    });
    return reply.redirect(`${q.redirect_uri}?code=${code}&state=${encodeURIComponent(q.state!)}`, 302);
  });
  idp.post("/token", async (req, reply) => {
    const b = req.body as Record<string, string>;
    const basic = Buffer.from(
      String(req.headers.authorization ?? "").replace(/^Basic /, ""),
      "base64",
    ).toString();
    const authed =
      basic === `${clientId}:${clientSecret}` ||
      (b.client_id === clientId && b.client_secret === clientSecret);
    if (!authed) return reply.code(401).send({ error: "invalid_client" });
    const c = codes.get(b.code!);
    codes.delete(b.code!);
    const challenge = createHash("sha256")
      .update(b.code_verifier ?? "")
      .digest("base64url");
    if (!c || c.challenge !== challenge || c.redirect !== b.redirect_uri)
      return reply.code(400).send({ error: "invalid_grant" });
    const now = Math.floor(Date.now() / 1000);
    const idToken = await new SignJWT({
      nonce: state.nonceOverride ?? c.nonce,
      email: c.user.email,
      email_verified: c.user.email_verified,
      name: c.user.name,
      groups: c.user.groups,
    })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(base)
      .setAudience(clientId)
      .setSubject(c.user.sub)
      .setIssuedAt(now)
      .setExpirationTime(now + 300)
      .sign(privateKey);
    return { access_token: randomUUID(), token_type: "Bearer", expires_in: 300, id_token: idToken };
  });
  await idp.listen({ port: opts.port ?? 0, host: opts.host ?? "127.0.0.1" });
  base = `http://localhost:${(idp.server.address() as { port: number }).port}`;
  return { idp, base, state };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { base } = await startMockIdp({ port: Number(process.env.MOCK_IDP_PORT ?? 4176) });
  console.log(`mock OpenID provider on ${base}`);
}

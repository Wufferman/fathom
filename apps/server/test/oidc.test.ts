import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { oidcSignIn, SYSTEM_ACTOR } from "@fathom/core";
import { buildApp } from "../src/app.js";
import { createRuntime } from "../src/runtime.js";
import { readConfig } from "../src/config.js";
import { startMockIdp, type IdpUser } from "./support/mock-idp.js";

describe("OpenID Connect sign-in", () => {
  let app: FastifyInstance;
  let close: () => Promise<void>;
  let kernel: Awaited<ReturnType<typeof createRuntime>>["kernel"];
  let idp: Awaited<ReturnType<typeof startMockIdp>>;

  beforeAll(async () => {
    idp = await startMockIdp();
    const cfg = readConfig({
      DB_URL: "sqlite::memory:",
      PUBLIC_URL: "https://isms.example.com",
      OIDC_ISSUER: idp.base,
      OIDC_ALLOW_INSECURE_HTTP: "true",
      OIDC_CLIENT_ID: "fathom",
      OIDC_CLIENT_SECRET: "s3cret",
      OIDC_AUTO_PROVISION: "true",
      OIDC_ALLOWED_DOMAINS: "example.com",
      OIDC_ROLE_CLAIM: "groups",
      OIDC_ROLE_MAP: "isms-auditors=auditor,isms-team=contributor,isms-team=isms_manager",
    });
    const rt = await createRuntime(cfg, () => undefined);
    close = rt.close;
    kernel = rt.kernel;
    app = await buildApp(rt.kernel, cfg);
    await app.inject({
      method: "POST",
      url: "/api/setup/bootstrap",
      payload: {
        email: "admin@example.com",
        displayName: "Admin",
        password: "correct horse battery",
        orgName: "ACME",
      },
    });
  }, 60000);
  afterAll(async () => {
    await app.close();
    await idp.idp.close();
    await close();
  });

  /** Runs the browser part of the flow; returns the final redirect and the session cookie. */
  async function signIn(user: IdpUser, tamper?: (callbackUrl: URL) => void, flowCookieOverride?: string) {
    idp.state.next = user;
    const start = await app.inject({ method: "GET", url: "/api/auth/oidc/login" });
    expect(start.statusCode).toBe(302);
    const flowCookie = String(start.headers["set-cookie"]).split(";")[0]!;
    expect(String(start.headers["set-cookie"])).toMatch(/HttpOnly/i);
    const authorize = new URL(String(start.headers.location));
    expect(authorize.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authorize.searchParams.get("redirect_uri")).toBe(
      "https://isms.example.com/api/auth/oidc/callback",
    );
    const back = await fetch(authorize, { redirect: "manual" });
    const cb = new URL(String(back.headers.get("location")));
    tamper?.(cb);
    const done = await app.inject({
      method: "GET",
      url: cb.pathname + cb.search,
      headers: { cookie: flowCookieOverride ?? flowCookie },
    });
    const session = String(done.headers["set-cookie"] ?? "")
      .split(/,(?=\s*\w+=)/)
      .find((c) => c.trim().startsWith("fathom_session") || c.trim().startsWith("__Host-fathom_session"));
    return { location: String(done.headers.location), session: session?.split(";")[0]?.trim() };
  }

  it("advertises the provider", async () => {
    const r = (await app.inject({ method: "GET", url: "/api/auth/providers" })).json();
    expect(r.oidc.label).toBe("Single sign-on");
  });

  it("links an existing account by verified email and keeps its roles when no group maps", async () => {
    const r = await signIn({
      sub: "u-admin",
      email: "Admin@Example.com",
      email_verified: true,
      name: "Admin",
    });
    expect(r.location).toBe("https://isms.example.com/");
    const me = (
      await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: r.session! } })
    ).json();
    expect(me.email).toBe("admin@example.com");
    expect(me.roles).toEqual(["admin"]);
    expect(me.sso).toBe(true);
  });

  it("provisions a new user with roles from the group claim and re-syncs them", async () => {
    const r = await signIn({
      sub: "u-1",
      email: "mia@example.com",
      email_verified: true,
      name: "Mia Holm",
      groups: ["isms-team"],
    });
    const me = (
      await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: r.session! } })
    ).json();
    expect(me.displayName).toBe("Mia Holm");
    expect(me.roles).toEqual(["isms_manager", "contributor"]);
    const again = await signIn({
      sub: "u-1",
      email: "mia@example.com",
      email_verified: true,
      name: "Mia Holm",
      groups: ["isms-auditors"],
    });
    const me2 = (
      await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: again.session! } })
    ).json();
    expect(me2.roles).toEqual(["auditor"]);
  });

  it("refuses unverified emails, other domains, a second identity for a linked account, and deactivated users", async () => {
    expect(
      (await signIn({ sub: "u-2", email: "bo@example.com", email_verified: false, name: "Bo" })).location,
    ).toContain("sso_error=sso_email_unverified");
    expect(
      (await signIn({ sub: "u-3", email: "eve@other.org", email_verified: true, name: "Eve" })).location,
    ).toContain("sso_error=sso_domain_not_allowed");
    expect(
      (await signIn({ sub: "u-evil", email: "admin@example.com", email_verified: true, name: "X" })).location,
    ).toContain("sso_error=sso_subject_mismatch");
    const mia = await kernel.store.table("app_user").find({ email: "mia@example.com" });
    await kernel.invoke("users.update", { id: mia!.id, active: false }, SYSTEM_ACTOR);
    expect(
      (await signIn({ sub: "u-1", email: "mia@example.com", email_verified: true, name: "Mia" })).location,
    ).toContain("sso_error=sso_inactive");
  });

  it("rejects a tampered state, a missing flow cookie and a wrong nonce", async () => {
    const user = { sub: "u-admin", email: "admin@example.com", email_verified: true, name: "Admin" };
    const tampered = await signIn(user, (u) => u.searchParams.set("state", "forged"));
    expect(tampered.location).toContain("sso_error=sso_invalid_response");
    expect(tampered.session).toBeUndefined();
    expect((await signIn(user, undefined, "fathom_oidc=")).location).toContain("sso_error=sso_flow_expired");
    idp.state.nonceOverride = "replayed";
    expect((await signIn(user)).location).toContain("sso_error=sso_invalid_response");
    idp.state.nonceOverride = null;
    const failures = await kernel.store.table("audit_log").list({ action: "auth.login_failed" });
    expect(failures.length).toBeGreaterThanOrEqual(7);
  });

  it("does not create accounts when provisioning is off", async () => {
    await expect(
      kernel.store.transaction((tx) =>
        oidcSignIn(
          kernel.context(tx, null),
          { sub: "u-9", email: "new@example.com", email_verified: true },
          { issuer: idp.base, autoProvision: false, defaultRoles: ["viewer"] },
        ),
      ),
    ).rejects.toMatchObject({ code: "sso_no_account" });
  });
});

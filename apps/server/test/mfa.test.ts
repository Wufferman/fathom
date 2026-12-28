import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { totpAt, totpStep } from "@fathom/core";
import { buildApp } from "../src/app.js";
import { createRuntime } from "../src/runtime.js";
import { readConfig } from "../src/config.js";

describe("two-step verification (TOTP)", () => {
  let app: FastifyInstance;
  let close: () => Promise<void>;
  let kernel: Awaited<ReturnType<typeof createRuntime>>["kernel"];
  const PW = "correct horse battery";
  beforeAll(async () => {
    const cfg = { ...readConfig({}), dbUrl: "sqlite::memory:" };
    const rt = await createRuntime(cfg, () => undefined);
    close = rt.close;
    kernel = rt.kernel;
    app = await buildApp(rt.kernel, cfg);
    await app.inject({
      method: "POST",
      url: "/api/setup/bootstrap",
      payload: { email: "admin@example.com", displayName: "Admin", password: PW, orgName: "ACME" },
    });
  }, 60000);
  afterAll(async () => {
    await app.close();
    await close();
  });

  let ip = 1;
  // Each login from its own address so the login rate limit (10/min per IP) does not interfere.
  const login = async (payload: Record<string, unknown>) => {
    const r = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      remoteAddress: `10.0.0.${ip++}`,
      payload: { email: "admin@example.com", password: PW, ...payload },
    });
    const cookie = String(r.headers["set-cookie"] ?? "").split(";")[0]!;
    return { r, cookie, csrf: r.statusCode === 200 ? (r.json().csrf as string) : "" };
  };
  const call = (s: { cookie: string; csrf: string }, method: string, url: string, payload?: object) =>
    app.inject({
      method: method as "POST",
      url,
      payload,
      headers: { cookie: s.cookie, "x-csrf-token": s.csrf },
    });

  let secret = "";
  let recovery: string[] = [];

  it("enrols only after a valid code and a correct password", async () => {
    const s = await login({});
    expect((await call(s, "POST", "/api/auth/mfa/begin", { password: "wrong password!" })).statusCode).toBe(
      400,
    );
    const begin = await call(s, "POST", "/api/auth/mfa/begin", { password: PW });
    expect(begin.statusCode).toBe(200);
    secret = begin.json().secret;
    expect(begin.json().uri).toContain("otpauth://totp/");
    expect((await call(s, "POST", "/api/auth/mfa/confirm", { code: "000000" })).json().error.code).toBe(
      "invalid_mfa_code",
    );
    // Not active yet: password alone still works
    expect((await login({})).r.statusCode).toBe(200);
    const ok = await call(s, "POST", "/api/auth/mfa/confirm", { code: await totpAt(secret, totpStep() - 1) });
    expect(ok.statusCode, ok.body).toBe(200);
    recovery = ok.json().recoveryCodes;
    expect(recovery).toHaveLength(10);
    const me = (await call(s, "GET", "/api/auth/me")).json();
    expect(me.mfaEnabled).toBe(true);
  });

  it("asks for a code after the password, rejects wrong and replayed codes, and audits failures", async () => {
    expect((await login({})).r.json().error.code).toBe("mfa_required");
    expect((await login({ code: "000000" })).r.json().error.code).toBe("invalid_mfa_code");
    const code = await totpAt(secret, totpStep());
    expect((await login({ code })).r.statusCode).toBe(200);
    expect((await login({ code })).r.json().error.code).toBe("invalid_mfa_code"); // replay
    const wrongPw = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      remoteAddress: "10.0.1.1",
      payload: { email: "admin@example.com", password: "nope nope nope", code },
    });
    expect(wrongPw.json().error.code).toBe("invalid_credentials"); // password is checked first
    const failures = await kernel.store.table("audit_log").list({ action: "auth.login_failed" });
    expect(failures.map((f) => (f.diff as { reason: string }).reason)).toEqual(
      expect.arrayContaining(["mfa", "password"]),
    );
  });

  it("accepts each recovery code once", async () => {
    expect((await login({ code: recovery[0]!.toUpperCase() })).r.statusCode).toBe(200);
    expect((await login({ code: recovery[0] })).r.json().error.code).toBe("invalid_mfa_code");
  });

  it("lets an admin reset a user's MFA and the user turn it off with the password", async () => {
    const s = await login({ code: recovery[1] });
    const users = (await call(s, "GET", "/api/users")).json();
    expect(users[0].mfaEnabled).toBe(true);
    expect((await call(s, "POST", "/api/auth/mfa/disable", { password: "wrong password!" })).statusCode).toBe(
      400,
    );
    expect((await call(s, "POST", "/api/auth/mfa/disable", { password: PW })).statusCode).toBe(200);
    const s2 = await login({});
    expect(s2.r.statusCode).toBe(200);
    expect((await call(s2, "POST", `/api/users/${users[0].id}/reset-mfa`, {})).statusCode).toBe(200);
    expect((await call(s2, "GET", "/api/auth/me")).statusCode).toBe(401); // reset signs the user out
    expect(
      (
        (await kernel.invoke(
          "auditLog.verify",
          {},
          { userId: users[0].id, displayName: "A", roles: ["admin"], experienceMode: "expert" },
        )) as { ok: boolean }
      ).ok,
    ).toBe(true);
  });
});

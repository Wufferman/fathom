import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SYSTEM_ACTOR, mailSettings, type Kernel, type MailRuntime, type Notifier } from "@fathom/core";
import { readConfig } from "../src/config.js";
import { sealer } from "../src/mail-service.js";
import { createRuntime } from "../src/runtime.js";

const KEY = "k".repeat(32);
const input = {
  host: "smtp.example.com",
  port: 587,
  security: "starttls",
  username: "ann",
  from: "Fathom <isms@example.com>",
  notifyTo: ["security@example.com"],
  address: "https://isms.example.com/",
};

describe("mail settings", () => {
  let k: Kernel;
  let close: () => Promise<void>;
  const call = (op: string, i: unknown = {}) => k.invoke<any>(op, i, SYSTEM_ACTOR);
  beforeAll(async () => {
    const rt = await createRuntime(
      readConfig({
        DB_URL: "sqlite::memory:",
        SECRET_KEY: KEY,
        SMTP_URL: "smtp://env:env-secret@mail.example.com",
        NOTIFY_EMAIL_FROM: "env@example.com",
        PUBLIC_URL: "https://env.example.com",
      }),
      () => undefined,
    );
    k = rt.kernel;
    close = rt.close;
  }, 60000);
  afterAll(() => close());

  it("starts from the environment, and never shows a password", async () => {
    const v = await call("mail.get");
    expect(v).toMatchObject({
      source: "environment",
      host: "mail.example.com",
      hasPassword: true,
      address: "https://env.example.com",
    });
    expect(JSON.stringify(v)).not.toContain("env-secret");
  });

  it("does not send the environment's password to another server", async () => {
    await expect(call("mail.update", input)).rejects.toMatchObject({ code: "password_needed" });
  });

  it("uses what an administrator saves, with the password encrypted and kept out of everything", async () => {
    await call("mail.update", { ...input, password: "s3cret-pass" });
    expect(await mailSettings(k)).toMatchObject({ host: "smtp.example.com", password: "s3cret-pass" });
    const everything = JSON.stringify([
      await call("mail.get"),
      await k.store.table("mail_settings").list(),
      await k.store.table("audit_log").list(),
      await call("backup.export"),
      await k.invoke("org.get", {}, null),
    ]);
    expect(everything).not.toContain("s3cret-pass");
    expect(await call("mail.get")).toMatchObject({ source: "saved", address: "https://isms.example.com" });
  });

  it("keeps the password for the same server only", async () => {
    await call("mail.update", { ...input, from: "other@example.com" });
    expect((await mailSettings(k))?.password).toBe("s3cret-pass");
    for (const change of [
      { host: "smtp.evil.example" },
      { port: 25 },
      { security: "auto" },
      { allowUntrusted: true },
      { username: "bob" },
    ])
      await expect(call("mail.update", { ...input, ...change })).rejects.toMatchObject({
        code: "password_needed",
      });
  });

  it("refuses what is not an address or a server", async () => {
    for (const bad of [
      { from: "nobody" },
      { from: "a@example.com\r\nBcc: x@example.com" },
      { host: "a b" },
      { address: "javascript:alert(1)" },
      { port: 0 },
    ])
      await expect(call("mail.update", { ...input, password: "x", ...bad })).rejects.toMatchObject({
        code: "validation",
      });
  });

  it("is for administrators only", async () => {
    const manager = { ...SYSTEM_ACTOR, roles: ["isms_manager" as const] };
    for (const op of ["mail.get", "mail.test", "mail.reset"])
      await expect(k.invoke(op, {}, manager)).rejects.toMatchObject({ status: 403 });
  });

  it("goes back to the environment, and the notifier follows without a restart", async () => {
    expect(await k.service<Notifier>("notifier")!.channels()).toEqual(["email"]);
    await call("mail.reset");
    expect(await call("mail.get")).toMatchObject({ source: "environment", host: "mail.example.com" });
  });
});

describe("sealing", () => {
  it("opens only with the same key", () => {
    const a = sealer(KEY);
    const s = a.seal("pæss");
    expect(s).not.toContain("pæss");
    expect(a.open(s)).toBe("pæss");
    expect(sealer("x".repeat(32)).open(s)).toBeNull();
    expect(sealer(null).open(s)).toBeNull();
    expect(a.open(s.slice(0, -4) + "AAAA")).toBeNull();
  });
  it("says so when there is no key", () => {
    const none: Pick<MailRuntime, "seal" | "open" | "sealed"> = sealer(null);
    expect(none.sealed).toBe(false);
    expect(none.open(none.seal("x"))).toBe("x");
  });
});

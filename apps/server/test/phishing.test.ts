import { createServer, type Socket } from "node:net";
import type { AddressInfo } from "node:net";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SYSTEM_ACTOR, newId, nowIso, type Actor, type Kernel, type Role } from "@fathom/core";
import { EXAMPLES } from "@fathom/module-phishing/examples";
import { runPhishing } from "@fathom/module-phishing";
import { buildApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import { createRuntime } from "../src/runtime.js";

/** A mail server that keeps what it gets, or refuses everything. */
function mailbox() {
  const box = { mails: [] as string[], refuse: false, port: 0, close: () => undefined as void };
  const server = createServer((s: Socket) => {
    let data = false;
    let buffer = "";
    s.write("220 test\r\n");
    s.on("error", () => undefined);
    s.on("data", (d) => {
      buffer += d.toString();
      for (let i; (i = buffer.indexOf("\r\n")) >= 0;) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        if (data) {
          if (line === ".") {
            data = false;
            s.write("250 ok\r\n");
          } else box.mails[box.mails.length - 1] += line + "\n";
        } else if (line === "DATA") {
          data = true;
          box.mails.push("");
          s.write("354 go\r\n");
        } else s.write(box.refuse && line.startsWith("MAIL") ? "550 no\r\n" : "250 ok\r\n");
      }
    });
  });
  return new Promise<typeof box>((done) =>
    server.listen(0, "127.0.0.1", () => {
      box.port = (server.address() as AddressInfo).port;
      box.close = () => void server.close();
      done(box);
    }),
  );
}
/** The parts of a mail, decoded. */
const parts = (mail: string) =>
  [...mail.matchAll(/base64\n\n([A-Za-z0-9+/=\n]+)/g)].map((m) => Buffer.from(m[1]!, "base64").toString());

const { title: _t, id: _i, level: _l, ...example } = EXAMPLES.en.find((x) => x.id === "password")!;
const input = { title: "Spring", language: "en", ...example, audience: { kind: "all" }, spreadDays: 1 };
const later = (days: number) => new Date(Date.now() + days * 864e5);

describe("phishing training", () => {
  let k: Kernel;
  let app: FastifyInstance;
  let box: Awaited<ReturnType<typeof mailbox>>;
  let close: () => Promise<void>;
  const people: Actor[] = [];
  const as = <T = any>(actor: Actor | null, op: string, i: unknown = {}) => k.invoke<T>(op, i, actor);
  const admin = <T = any>(op: string, i: unknown = {}) => as<T>(people[0]!, op, i);
  const row = async (round: string, who: Actor) =>
    (await k.store.table("phishing_mail").list({ round_id: round, user_id: who.userId }))[0]!;

  beforeAll(async () => {
    box = await mailbox();
    const cfg = readConfig({ DB_URL: "sqlite::memory:" });
    const rt = await createRuntime(cfg, () => undefined);
    k = rt.kernel;
    close = rt.close;
    app = await buildApp(rt.kernel, cfg);
    for (const id of ["training", "incidents", "phishing"])
      await k.invoke("modules.setEnabled", { id, enabled: true }, SYSTEM_ACTOR);
    const roles: Role[] = ["admin", "isms_manager", "contributor", "auditor", "viewer", "viewer"];
    for (const [n, role] of roles.entries()) {
      const u = {
        id: newId(),
        email: `p${n}@example.com`,
        display_name: `Person ${n}`,
        roles: [role],
        active: true,
        password_hash: null,
        locale: "en",
        experience_mode: "standard",
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      await k.store.table("app_user").insert(u);
      people.push({ ...SYSTEM_ACTOR, userId: u.id, displayName: u.display_name, roles: [role] });
    }
  }, 60000);
  afterAll(async () => {
    await app.close();
    await close();
    box.close();
  });

  it("does not start without a mail server", async () => {
    const { id } = await admin("phishing.save", input);
    await expect(admin("phishing.start", { id })).rejects.toMatchObject({ code: "mail_not_set_up" });
    await admin("phishing.delete", { id });
    await admin("mail.update", {
      host: "127.0.0.1",
      port: box.port,
      security: "auto",
      from: "Fathom <isms@example.com>",
      address: "https://isms.example.com",
    });
  });

  it("cleans the styled mail, writes its plain text, and wants a link in both", async () => {
    const html = `<p onclick="x()">Hi</p><script>x()</script><a href="https://evil.example">Go</a>`;
    const { id } = await admin("phishing.save", { ...input, body: "", html });
    const saved = await admin("phishing.get", { id });
    expect(saved.html).toBe(`<p>Hi</p>\n<a href="link">Go</a>`);
    expect(saved.body).toBe("Hi\n\n[Go](link)");
    await admin("phishing.delete", { id });
    for (const bad of [
      { body: "", html: "<p>Hi</p>" },
      { body: "Hi", html },
      { body: "", html: null },
    ])
      await expect(admin("phishing.save", { ...input, ...bad })).rejects.toMatchObject({ code: "no_link" });
  });

  it("sends only from the organisation's own domain", async () => {
    await expect(
      admin("phishing.save", { ...input, fromAddress: "it@another-company.example" }),
    ).rejects.toMatchObject({ code: "foreign_sender" });
    await expect(
      admin("phishing.save", { ...input, fromAddress: "it@evilexample.com" }),
    ).rejects.toMatchObject({ code: "foreign_sender" });
    await admin(
      "phishing.delete",
      await admin("phishing.save", { ...input, fromAddress: "it@mail.example.com" }),
    );
  });

  it("is prepared and started by administrators only, and is a secret while it runs", async () => {
    const { id } = await admin("phishing.save", input);
    for (const p of people.slice(1))
      for (const op of ["phishing.start", "phishing.test", "phishing.delete", "phishing.finish"])
        await expect(as(p, op, { id }), op).rejects.toMatchObject({ status: 403 });
    expect(await admin("phishing.start", { id })).toEqual({ people: 6 });
    for (const p of people.slice(2)) {
      expect(await as(p, "phishing.list")).toEqual([]);
      await expect(as(p, "phishing.get", { id })).rejects.toMatchObject({ status: 403 });
      await expect(as(p, "phishing.names", { id })).rejects.toMatchObject({ status: 403 });
      await expect(as(p, "phishing.inbox")).rejects.toMatchObject({ status: 404 });
    }
    await expect(admin("phishing.save", { ...input, id })).rejects.toMatchObject({ code: "started" });

    // One leaves before the mail goes out.
    await k.store.table("app_user").update(people[5]!.userId, { active: false });
    expect(await runPhishing(k, new Date(Date.now() - 1000))).toEqual({ sent: 0, failed: 0 });
    expect(await runPhishing(k, later(4))).toEqual({ sent: 5, failed: 0 });
    expect(await runPhishing(k, later(4))).toEqual({ sent: 0, failed: 0 });
    expect(box.mails).toHaveLength(5);

    const m = await row(id, people[2]!);
    const [text, html] = parts(box.mails.find((x) => x.includes("p2@example.com"))!);
    expect(text).toContain("Hi Person,");
    expect(text).toContain(`Keep my password: https://isms.example.com/m/${m.token}`);
    expect(html).toContain(`href="https://isms.example.com/m/${m.token}"`);
    expect(html).toContain("background-color:#1f5fa8");
    expect(box.mails[0]).toMatch(/^From: "?IT Support"? <isms@example\.com>$/m);
  });

  it("counts a click when the person continues, without signing in, and shows the signs", async () => {
    const [r] = await admin("phishing.list");
    const { token } = await row(r.id, people[2]!);
    const post = (t: string) =>
      app.inject({ method: "POST", url: "/api/phishing/open", payload: { token: t } });
    const res = await post(token as string);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ test: false, language: "en", signs: example.signs });
    expect(res.body).not.toContain("p2@example.com");
    expect((await post("0".repeat(32))).statusCode).toBe(404);
    expect((await post(`test-${r.id}`)).json()).toMatchObject({ test: true });
    const [again] = await admin("phishing.list");
    expect(again.totals).toMatchObject({ sent: 5, clicked: 1, reported: 0 });
  });

  it("recognises a training mail that is reported, by its subject or its link", async () => {
    const [r] = await admin("phishing.list");
    expect(
      await as(people[3]!, "phishing.report", { subject: "Fwd: SV:  your password EXPIRES today" }),
    ).toMatchObject({
      training: true,
    });
    const { token } = await row(r.id, people[4]!);
    expect(
      await as(people[4]!, "phishing.report", {
        subject: "?",
        text: `see https://isms.example.com/m/${token}`,
      }),
    ).toMatchObject({ training: true });
    // Somebody else's mail is recognised, but does not count for them or for the one who got it.
    const other = await row(r.id, people[1]!);
    expect(
      await as(people[0]!, "phishing.report", { subject: "?", text: String(other.token) }),
    ).toMatchObject({ training: true });
    expect((await admin("phishing.list"))[0].totals).toMatchObject({ clicked: 1, reported: 2 });
    expect(await k.store.table("incident").count()).toBe(0);
  });

  it("makes an incident of any other reported mail, whoever reports it", async () => {
    await expect(as(null, "phishing.report", { subject: "x" })).rejects.toMatchObject({ status: 401 });
    expect(
      await as(people[4]!, "phishing.report", {
        subject: "You won",
        from: "x@evil.example",
        text: "<b>hi</b>",
      }),
    ).toEqual({ training: false });
    expect((await k.store.table("incident").list())[0]).toMatchObject({
      title: "Suspicious mail: You won",
      category: "phishing",
      source: "Person 4",
    });
  });

  it("logs every look at the names", async () => {
    const [r] = await admin("phishing.list");
    const names = await as(people[1]!, "phishing.names", { id: r.id });
    expect(names.find((n: { name: string }) => n.name === "Person 2").clickedAt).toBeTruthy();
    expect(names.find((n: { name: string }) => n.name === "Person 5")).toMatchObject({ sentAt: null });
    const log = await k.store.table("audit_log").list({ action: "phishing.names_viewed" });
    expect(log).toHaveLength(1);
    // Neither clicks nor reports are in the log with a name.
    const all = JSON.stringify(await k.store.table("audit_log").list());
    expect(all).not.toContain("clicked_at");
  });

  it("ends by itself, fills in the training records without saying who clicked, and forgets the names", async () => {
    const [r] = await admin("phishing.list");
    await runPhishing(k, later(10));
    expect((await admin("phishing.list"))[0].status).toBe("running");
    await runPhishing(k, later(12));
    const viewer = await as(people[4]!, "phishing.list");
    expect(viewer).toMatchObject([{ status: "finished", totals: { sent: 5, clicked: 1, reported: 2 } }]);
    expect((await k.store.table("training").list())[0]).toMatchObject({
      training_type: "phishing_simulation",
    });
    const records = await k.store.table("training_record").list();
    expect(records).toHaveLength(5);
    expect(new Set(records.map((x) => x.result))).toEqual(new Set(["completed"]));
    // A click after the end does not count.
    await as(null, "phishing.open", { token: (await row(r.id, people[1]!)).token });
    expect((await admin("phishing.list"))[0].totals.clicked).toBe(1);

    expect(await as(people[1]!, "phishing.names", { id: r.id })).not.toEqual([]);
    await runPhishing(k, later(120));
    expect(await as(people[1]!, "phishing.names", { id: r.id })).toEqual([]);
    expect((await admin("phishing.list"))[0].totals).toMatchObject({ sent: 5, clicked: 1, reported: 2 });
  });

  it("stops sending when the round is ended meanwhile", async () => {
    const { id } = await admin("phishing.save", input);
    await admin("phishing.start", { id });
    const before = box.mails.length;
    const pass = runPhishing(k, later(4));
    while (box.mails.length === before) await new Promise((r) => setTimeout(r, 1));
    await admin("phishing.finish", { id });
    await pass;
    expect(box.mails.length).toBeLessThan(before + 5);
    expect((await admin("phishing.get", { id })).status).toBe("finished");
    await admin("phishing.delete", { id });
  });

  it("tries again when the mail server refuses, three times, and hides small rounds", async () => {
    const { id } = await admin("phishing.save", {
      ...input,
      audience: { kind: "roles", ids: ["contributor", "auditor"] },
    });
    await admin("phishing.start", { id });
    box.refuse = true;
    for (const day of [4, 5]) expect((await runPhishing(k, later(day))).failed).toBe(2);
    expect((await admin("phishing.get", { id })).error).toMatch(/550/);
    box.refuse = false;
    expect(await runPhishing(k, later(6))).toEqual({ sent: 2, failed: 0 });
    expect((await admin("phishing.get", { id })).error).toBeNull();
    await admin("phishing.finish", { id });
    const seen = await as(people[4]!, "phishing.list");
    expect(seen.find((x: { id: string }) => x.id === id).totals).toBeNull();
    const text = JSON.stringify(await k.store.table("training").list());
    expect(text).not.toContain("2 people got");
  });
});

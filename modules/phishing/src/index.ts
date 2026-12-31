import { z } from "zod";
import {
  AppError,
  SYSTEM_ACTOR,
  bareAddress,
  can,
  defineOp,
  deliverMail,
  mailSettings,
  notFound,
  nowIso,
  publicAddress,
  ROLES,
  type Kernel,
  type ModuleManifest,
  type OpContext,
  type Row,
  type UserRow,
} from "@fathom/core";
import { cleanHtml, linksIn, parseHtml, textOf } from "./html.js";
import { compose, fillMail, hasLink, moments, type MailText, type Sign } from "./message.js";

export interface Audience {
  kind: "all" | "roles" | "people";
  /** Role names or user ids. */
  ids: string[];
}

export interface RoundRow extends Row {
  title: string;
  status: "draft" | "running" | "finished";
  language: "en" | "da";
  from_name: string;
  from_address: string | null;
  subject: string;
  body: string;
  html: string | null;
  signs: Sign[] | null;
  audience: Audience | null;
  spread_days: number;
  started_at: string | null;
  finished_at: string | null;
  training_id: string | null;
}

/** One person's mail in a round. */
interface MailRow extends Row {
  round_id: string;
  /** Emptied when names are no longer kept (the setting namesKeptDays). */
  user_id: string | null;
  /** What the link ends with; says nothing by itself. */
  token: string;
  send_at: string;
  sent_at: string | null;
  attempts: number;
  error: string | null;
  clicked_at: string | null;
  reported_at: string | null;
}

export const phishingSettings = z.object({
  /** Days a round stays open for clicks and reports after its last mail. */
  openDays: z.number().int().min(1).max(60).default(7),
  /** Days after a round ends until who clicked and who reported is forgotten; the totals stay. */
  namesKeptDays: z.number().int().min(0).max(730).default(90),
});

const ATTEMPTS = 3;
/** Totals of fewer people than this would tell who, so only those who may see results get them. */
export const SMALL_ROUND = 5;
const DEMO_SENDER = "post@demo.example";

const rounds = (ctx: OpContext) => ctx.store.table<RoundRow>("phishing_round");
const mails = (ctx: OpContext) => ctx.store.table<MailRow>("phishing_mail");
const company = async (ctx: OpContext) =>
  String((await ctx.store.table("organization").list())[0]?.name ?? "");

const newToken = () =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

const mailText = (r: RoundRow): MailText => ({
  fromName: r.from_name,
  subject: r.subject,
  body: r.body,
  html: r.html,
  signs: r.signs ?? [],
});

async function round(ctx: OpContext, id: string): Promise<RoundRow> {
  const r = await rounds(ctx).get(id);
  if (!r) throw notFound("Round");
  return r;
}

async function totals(ctx: OpContext, id: string) {
  const m = mails(ctx);
  const [people, sent, clicked, reported, failed] = await Promise.all([
    m.count({ round_id: id }),
    m.count({ round_id: id, sent_at: { ne: null } }),
    m.count({ round_id: id, clicked_at: { ne: null } }),
    m.count({ round_id: id, reported_at: { ne: null } }),
    m.count({ round_id: id, sent_at: null, attempts: { gt: ATTEMPTS - 1 } }),
  ]);
  return { people, sent, clicked, reported, failed };
}

/** The sender's address: the round's own, or the one all mail is sent from. */
async function sender(ctx: OpContext, r: RoundRow): Promise<string> {
  const settings = await mailSettings(ctx.kernel, ctx.store);
  return r.from_address ?? (settings && bareAddress(settings.from)) ?? DEMO_SENDER;
}

/** Only from the organisation's own domain: this trains colleagues, it does not pretend to be another company. */
async function checkSender(ctx: OpContext, address: string | null) {
  if (!address) return;
  const settings = await mailSettings(ctx.kernel, ctx.store);
  const own = settings && bareAddress(settings.from)?.split("@")[1];
  const domain = address.toLowerCase().split("@")[1]!;
  if (own && domain !== own && !domain.endsWith(`.${own}`))
    throw new AppError("foreign_sender", `The sender's address must be at ${own}`, 400);
}

/** What a person sees afterwards: their mail, and what should have made them stop. */
async function reveal(ctx: OpContext, r: RoundRow, userId: string | null) {
  const user = userId ? await ctx.store.table<UserRow>("app_user").get(userId) : undefined;
  const m = fillMail(mailText(r), { name: user?.display_name ?? "…", company: await company(ctx) });
  return { language: r.language, from: `${m.fromName} <${await sender(ctx, r)}>`, ...m };
}

async function audienceOf(ctx: OpContext, a: Audience): Promise<UserRow[]> {
  const users = await ctx.store.table<UserRow>("app_user").list({ active: true });
  return users.filter(
    (u) =>
      bareAddress(u.email) &&
      (a.kind === "all" ||
        (a.kind === "roles" ? (u.roles as string[]).some((x) => a.ids.includes(x)) : a.ids.includes(u.id))),
  );
}

async function finish(ctx: OpContext, r: RoundRow): Promise<void> {
  // Whoever has not got the mail yet does not get it.
  await mails(ctx).deleteWhere({ round_id: r.id, sent_at: null });
  const t = await totals(ctx, r.id);
  let trainingId: string | null = null;
  if (ctx.kernel.isEnabled("training") && t.sent) {
    // Who took part goes in the training records; who clicked does not, since far more people can read those.
    const sys = ctx.kernel.context(ctx.store, SYSTEM_ACTOR);
    trainingId = (
      await sys.call<Row>("training.create", {
        title: r.title,
        training_type: "phishing_simulation",
        held_at: r.started_at,
        mandatory: false,
        description:
          t.sent >= SMALL_ROUND
            ? `${t.sent} people got a training mail; ${t.clicked} clicked the link and ${t.reported} reported it.`
            : "A round of phishing training.",
      })
    ).id;
    const users = new Map((await ctx.store.table<UserRow>("app_user").list()).map((u) => [u.id, u]));
    for (const m of await mails(ctx).list({ round_id: r.id })) {
      const u = m.user_id && users.get(m.user_id);
      if (u)
        await sys.call("training_record.create", {
          person_name: u.display_name,
          user_id: u.id,
          training_id: trainingId,
          completed_at: m.sent_at,
          result: "completed",
        });
    }
  }
  await rounds(ctx).update(
    r.id,
    ctx.stamp({ status: "finished" as const, finished_at: nowIso(), training_id: trainingId }),
  );
  await ctx.audit("phishing.finish", "phishing_round", r.id, { title: r.title, ...t });
}

/**
 * Sends what is due, ends rounds that have been open long enough, and forgets names that are no longer kept. The server
 * calls it every minute. Mail goes out outside any transaction, and never twice: a mail counts as sent before the mail
 * server gets it, and as unsent again only when the server refused it.
 */
export async function runPhishing(
  kernel: Kernel,
  now = new Date(),
): Promise<{ sent: number; failed: number }> {
  const done = { sent: 0, failed: 0 };
  if (!kernel.isEnabled("phishing")) return done;
  const ctx = kernel.context(kernel.store, SYSTEM_ACTOR);
  const { openDays, namesKeptDays } = phishingSettings.parse(await kernel.moduleSettings("phishing"));
  const at = now.toISOString();
  for (const r of await rounds(ctx).list({ status: "running" })) {
    const address = await publicAddress(kernel);
    const from = await sender(ctx, r);
    const org = await company(ctx);
    const due = await mails(ctx).list(
      { round_id: r.id, sent_at: null, send_at: { lt: at }, attempts: { lt: ATTEMPTS } },
      { orderBy: [{ column: "send_at" }], limit: 200 },
    );
    for (const m of due) {
      // Ended or deleted since: sending can take a while.
      if ((await rounds(ctx).get(r.id))?.status !== "running") break;
      const user = m.user_id ? await ctx.store.table<UserRow>("app_user").get(m.user_id) : undefined;
      if (!user?.active) {
        await mails(ctx).update(m.id, { attempts: ATTEMPTS, error: "The account is no longer active" });
        continue;
      }
      await mails(ctx).update(m.id, { sent_at: at });
      try {
        if (!address) throw new Error("This site's address is not set (Admin → Mail)");
        const url = `${address}/m/${m.token}`;
        const mail = fillMail(mailText(r), { name: user.display_name, company: org });
        await deliverMail(kernel, {
          from: `"${mail.fromName.replace(/["\\]/g, "")}" <${from}>`,
          to: user.email,
          ...compose(mail, url),
        });
        done.sent++;
      } catch (e) {
        await mails(ctx).update(m.id, {
          sent_at: null,
          attempts: m.attempts + 1,
          error: (e as Error).message.slice(0, 200),
          send_at: new Date(now.getTime() + 15 * 60_000).toISOString(),
        });
        // The next one would most likely fail as well: try again in a while rather than wait for each.
        if (++done.failed >= 3) return done;
      }
    }
    if ((await rounds(ctx).get(r.id))?.status !== "running") continue;
    const last = (await mails(ctx).list({ round_id: r.id })).reduce(
      (n, m) => Math.max(n, m.sent_at ? Date.parse(m.sent_at) : m.attempts < ATTEMPTS ? Infinity : 0),
      Date.parse(r.started_at ?? at),
    );
    if (last + openDays * 864e5 < now.getTime())
      await kernel.store.transaction((tx) => finish(kernel.context(tx, SYSTEM_ACTOR), r));
  }
  const forget = new Date(now.getTime() - namesKeptDays * 864e5).toISOString();
  for (const r of await rounds(ctx).list({ status: "finished", finished_at: { lt: forget } }))
    for (const m of await mails(ctx).list({ round_id: r.id, user_id: { ne: null } }))
      await mails(ctx).update(m.id, { user_id: null });
  return done;
}

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^\P{Cc}*$/u, "Must be one line");
const roundInput = z.object({
  title: line(120),
  language: z.enum(["en", "da"]),
  fromName: line(80).regex(/^[^<>@]*$/, "A name, not an address"),
  fromAddress: z.email().max(200).nullable().default(null),
  subject: line(160),
  /** The styled mail; what is not allowed in it is left out. */
  html: z.string().max(100_000).nullable().default(null),
  /** The plain-text version. Empty: written from the styled one. */
  body: z.string().trim().max(20_000).default(""),
  signs: z
    .array(z.object({ quote: z.string().trim().max(200), why: z.string().trim().min(1).max(400) }))
    .min(1)
    .max(12),
  audience: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("all"), ids: z.array(z.string()).max(0).default([]) }),
    z.object({ kind: z.literal("roles"), ids: z.array(z.enum(ROLES)).max(10) }),
    z.object({ kind: z.literal("people"), ids: z.array(z.string()).max(5000) }),
  ]),
  spreadDays: z.number().int().min(1).max(20),
});
const byId = z.object({ id: z.string() });

const publicRound = (r: RoundRow) => ({
  id: r.id,
  title: r.title,
  status: r.status,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
});

/** "Fwd: SV: Hello" → "hello" */
const plainSubject = (s: string) =>
  s
    .replace(/^\s*((re|fwd?|vs|sv|aw|wg)\s*:\s*)+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

export const phishingModule: ModuleManifest = {
  id: "phishing",
  version: "0.1.0",
  displayName: "Phishing training",
  description:
    "Training mails that teach people to spot fake ones, and a place to report suspicious mail (6.3, 7.3).",
  category: "governance",
  dependsOn: [
    { id: "training", optional: true },
    { id: "incidents", optional: true },
  ],
  migrations: [
    {
      name: "0001_phishing",
      ops: [
        {
          op: "createTable",
          table: {
            name: "phishing_round",
            columns: [
              { name: "title", type: "text" },
              { name: "status", type: "text" },
              { name: "language", type: "text" },
              { name: "from_name", type: "text" },
              { name: "from_address", type: "text", nullable: true },
              { name: "subject", type: "text" },
              { name: "body", type: "longtext" },
              { name: "signs", type: "json", nullable: true },
              { name: "audience", type: "json", nullable: true },
              { name: "spread_days", type: "int" },
              { name: "started_at", type: "timestamp", nullable: true },
              { name: "finished_at", type: "timestamp", nullable: true },
              { name: "training_id", type: "id", nullable: true },
            ],
          },
        },
        {
          op: "createTable",
          table: {
            name: "phishing_mail",
            columns: [
              { name: "round_id", type: "id" },
              { name: "user_id", type: "id", nullable: true },
              { name: "token", type: "text" },
              { name: "send_at", type: "timestamp" },
              { name: "sent_at", type: "timestamp", nullable: true },
              { name: "attempts", type: "int" },
              { name: "error", type: "text", nullable: true },
              { name: "clicked_at", type: "timestamp", nullable: true },
              { name: "reported_at", type: "timestamp", nullable: true },
            ],
            indexes: [
              { name: "phishing_mail_token", columns: ["token"], unique: true },
              { name: "phishing_mail_round", columns: ["round_id"] },
              { name: "phishing_mail_user", columns: ["user_id"] },
            ],
          },
        },
      ],
    },
    {
      name: "0002_styled_mail",
      ops: [
        {
          op: "addColumn",
          table: "phishing_round",
          column: { name: "html", type: "longtext", nullable: true },
        },
      ],
    },
  ],
  permissions: [
    { id: "phishing.read", description: "View the totals of finished phishing training" },
    { id: "phishing.results", description: "View running rounds and all totals" },
    { id: "phishing.names", description: "See who clicked and who reported (every look is logged)" },
    { id: "admin.phishing", description: "Prepare, start and end phishing training" },
  ],
  settingsSchema: phishingSettings,
  ops: [
    defineOp({
      name: "phishing.list",
      method: "GET",
      path: "/phishing/rounds",
      permission: "phishing.read",
      summary: "Rounds of phishing training with how many clicked and reported",
      input: z.object({}),
      async handler(ctx) {
        const all = can(ctx.actor, "phishing.results");
        const out = [];
        // A running round is a secret to everyone who may get its mail.
        for (const r of await rounds(ctx).list(all ? {} : { status: "finished" })) {
          const t = await totals(ctx, r.id);
          out.push({ ...publicRound(r), totals: all || t.sent >= SMALL_ROUND ? t : null });
        }
        const when = (r: { startedAt: string | null }) => r.startedAt ?? "9999";
        return out.sort((a, b) => when(b).localeCompare(when(a)));
      },
    }),
    defineOp({
      name: "phishing.get",
      method: "GET",
      path: "/phishing/rounds/:id",
      permission: "phishing.results",
      summary: "One round of phishing training: its mail and its totals",
      input: byId,
      async handler(ctx, { id }) {
        const r = await round(ctx, id);
        const waiting = await mails(ctx).list(
          { round_id: id, sent_at: null, attempts: { lt: ATTEMPTS } },
          { orderBy: [{ column: "send_at", direction: "desc" }], limit: 1 },
        );
        const trouble = (await mails(ctx).list({ round_id: id, sent_at: null, error: { ne: null } }))[0];
        return {
          ...publicRound(r),
          language: r.language,
          ...mailText(r),
          fromAddress: r.from_address,
          sender: await sender(ctx, r),
          company: await company(ctx),
          audience: r.audience,
          spreadDays: r.spread_days,
          trainingId: r.training_id,
          totals: await totals(ctx, id),
          lastSendAt: waiting[0]?.send_at ?? null,
          error: trouble?.error ?? null,
        };
      },
    }),
    defineOp({
      name: "phishing.setup",
      method: "GET",
      path: "/phishing/setup",
      permission: "admin.phishing",
      summary: "Whether mail is set up for sending training mails",
      input: z.object({}),
      async handler(ctx) {
        const demo = ctx.kernel.runtime === "local";
        const settings = await mailSettings(ctx.kernel, ctx.store);
        return {
          mail: demo || !!settings,
          address: demo || !!(await publicAddress(ctx.kernel, ctx.store)),
          sender: (settings && bareAddress(settings.from)) ?? DEMO_SENDER,
          company: await company(ctx),
        };
      },
    }),
    defineOp({
      name: "phishing.save",
      method: "POST",
      path: "/phishing/rounds",
      permission: "admin.phishing",
      summary: "Prepare a round, or change one that has not started",
      input: roundInput.extend({ id: z.string().optional() }),
      async handler(ctx, { id, ...i }) {
        await checkSender(ctx, i.fromAddress);
        const styled = i.html?.trim() ? parseHtml(i.html).nodes : null;
        const body = i.body || (styled ? textOf(styled) : "");
        if (!hasLink(body) || (styled && !linksIn(styled)))
          throw new AppError("no_link", "The mail needs a link, in both versions", 400);
        const values = {
          title: i.title,
          language: i.language,
          from_name: i.fromName,
          from_address: i.fromAddress,
          subject: i.subject,
          body,
          html: styled && cleanHtml(i.html!),
          signs: i.signs,
          audience: i.audience,
          spread_days: i.spreadDays,
        };
        if (id) {
          const before = await round(ctx, id);
          if (before.status !== "draft") throw new AppError("started", "The round has already started", 409);
          await rounds(ctx).update(id, ctx.stamp(values));
          await ctx.audit("phishing.update", "phishing_round", id, { title: i.title });
          return { id };
        }
        const row = ctx.stamp({ ...values, status: "draft" } as unknown as RoundRow, true);
        await rounds(ctx).insert(row);
        await ctx.audit("phishing.create", "phishing_round", row.id, { title: i.title });
        return { id: row.id };
      },
    }),
    defineOp({
      name: "phishing.delete",
      method: "DELETE",
      path: "/phishing/rounds/:id",
      permission: "admin.phishing",
      input: byId,
      async handler(ctx, { id }) {
        const r = await round(ctx, id);
        if (r.status === "running") throw new AppError("running", "End the round first", 409);
        await mails(ctx).deleteWhere({ round_id: id });
        await rounds(ctx).delete(id);
        await ctx.audit("phishing.delete", "phishing_round", id, { title: r.title });
        return { ok: true };
      },
    }),
    defineOp({
      name: "phishing.test",
      method: "POST",
      path: "/phishing/rounds/:id/test",
      permission: "admin.phishing",
      summary: "Send a round's mail to yourself, without counting it",
      mutates: false, // talks to the mail server
      input: byId,
      async handler(ctx, { id }) {
        const r = await round(ctx, id);
        const me = await ctx.store.table<UserRow>("app_user").get(ctx.actor!.userId);
        const address = await publicAddress(ctx.kernel, ctx.store);
        if (!me) throw notFound("User");
        if (!address) throw new AppError("no_address", "This site's address is not set (Admin → Mail)", 409);
        const mail = fillMail(mailText(r), { name: me.display_name, company: await company(ctx) });
        const url = `${address}/m/test-${r.id}`;
        try {
          await deliverMail(ctx.kernel, {
            from: `"${mail.fromName.replace(/["\\]/g, "")}" <${await sender(ctx, r)}>`,
            to: me.email,
            ...compose(mail, url),
          });
        } catch (e) {
          if (e instanceof AppError) throw e;
          throw new AppError("mail_failed", (e as Error).message, 502);
        }
        return { to: me.email };
      },
    }),
    defineOp({
      name: "phishing.start",
      method: "POST",
      path: "/phishing/rounds/:id/start",
      permission: "admin.phishing",
      summary: "Start a round: its mails go out over the days it was given",
      input: byId,
      async handler(ctx, { id }) {
        const r = await round(ctx, id);
        if (r.status !== "draft") throw new AppError("started", "The round has already started", 409);
        const demo = ctx.kernel.runtime === "local";
        if (!demo && !(await mailSettings(ctx.kernel, ctx.store)))
          throw new AppError("mail_not_set_up", "Mail is not set up (Admin → Mail)", 409);
        if (!demo && !(await publicAddress(ctx.kernel, ctx.store)))
          throw new AppError("no_address", "This site's address is not set (Admin → Mail)", 409);
        await checkSender(ctx, r.from_address);
        const people = await audienceOf(ctx, r.audience ?? { kind: "all", ids: [] });
        if (!people.length) throw new AppError("nobody", "Nobody with an active account was chosen", 400);
        // In random order, so that who gets it first says nothing.
        const order = people.map((u) => ({ u, n: Math.random() })).sort((a, b) => a.n - b.n);
        const when = moments(new Date(), r.spread_days, order.length);
        const now = nowIso();
        await mails(ctx).insertMany(
          order.map(({ u }, n) =>
            ctx.stamp(
              {
                round_id: id,
                user_id: u.id,
                token: newToken(),
                // The demo sends nothing: its mails are in the pretend inbox at once.
                send_at: demo ? now : when[n]!.toISOString(),
                sent_at: demo ? now : null,
                attempts: 0,
                error: null,
                clicked_at: null,
                reported_at: null,
              } as unknown as MailRow,
              true,
            ),
          ),
        );
        await rounds(ctx).update(id, ctx.stamp({ status: "running" as const, started_at: now }));
        await ctx.audit("phishing.start", "phishing_round", id, { title: r.title, people: people.length });
        return { people: people.length };
      },
    }),
    defineOp({
      name: "phishing.finish",
      method: "POST",
      path: "/phishing/rounds/:id/finish",
      permission: "admin.phishing",
      summary: "End a round now; mails that have not gone out are dropped",
      input: byId,
      async handler(ctx, { id }) {
        const r = await round(ctx, id);
        if (r.status !== "running") throw new AppError("not_running", "The round is not running", 409);
        await finish(ctx, r);
        return { ok: true };
      },
    }),
    defineOp({
      name: "phishing.names",
      // A POST although it reads: each look is written to the audit log, and no AI client gets it as a tool.
      method: "POST",
      path: "/phishing/rounds/:id/names",
      permission: "phishing.names",
      summary: "Who clicked and who reported; the look is logged",
      input: byId,
      async handler(ctx, { id }) {
        const r = await round(ctx, id);
        await ctx.audit("phishing.names_viewed", "phishing_round", id, { title: r.title });
        const users = new Map(
          (await ctx.store.table<UserRow>("app_user").list()).map((u) => [u.id, u.display_name]),
        );
        const rows = (await mails(ctx).list({ round_id: id })).filter((m) => m.user_id);
        return rows
          .map((m) => ({
            name: users.get(m.user_id!) ?? "—",
            sentAt: m.sent_at,
            clickedAt: m.clicked_at,
            reportedAt: m.reported_at,
            error: m.sent_at ? null : m.error,
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
      },
    }),
    defineOp({
      name: "phishing.open",
      method: "POST",
      path: "/phishing/open",
      permission: null, // whoever has the link; it ends in 128 random bits
      rateLimit: 120,
      summary: "A person continued from the link in a training mail",
      input: z.object({ token: z.string().max(60) }),
      async handler(ctx, { token }) {
        const gone = () => new AppError("not_found", "This link is not in use", 404);
        if (token.startsWith("test-")) {
          const r = await rounds(ctx).get(token.slice(5));
          if (!r) throw gone();
          return { ...(await reveal(ctx, r, null)), test: true };
        }
        const m = await mails(ctx).find({ token });
        const r = m && (await rounds(ctx).get(m.round_id));
        if (!m || !r) throw gone();
        if (r.status === "running" && !m.clicked_at) await mails(ctx).update(m.id, { clicked_at: nowIso() });
        return { ...(await reveal(ctx, r, m.user_id)), test: false };
      },
    }),
    defineOp({
      name: "phishing.report",
      method: "POST",
      path: "/phishing/report",
      summary: "Report a suspicious mail: a training mail is recognised, anything else becomes an incident",
      input: z.object({
        from: z.string().trim().max(200).default(""),
        subject: line(300),
        text: z.string().max(20000).default(""),
      }),
      async handler(ctx, i) {
        const me = ctx.actor!.userId;
        const mine = (await mails(ctx).list({ user_id: me, sent_at: { ne: null } })).reverse();
        const inText = [...`${i.text} ${i.subject}`.matchAll(/\b[0-9a-f]{32}\b/g)].map((x) => x[0]);
        let hit = inText.length ? await mails(ctx).find({ token: { in: inText } }) : undefined;
        for (const m of hit ? [] : mine) {
          const r = await rounds(ctx).get(m.round_id);
          if (r && plainSubject((await reveal(ctx, r, me)).subject) === plainSubject(i.subject)) {
            hit = m;
            break;
          }
        }
        if (hit) {
          const r = await round(ctx, hit.round_id);
          if (hit.user_id === me && r.status === "running" && !hit.reported_at)
            await mails(ctx).update(hit.id, { reported_at: nowIso() });
          return { training: true as const, ...(await reveal(ctx, r, me)) };
        }
        // Everyone may report, whatever they may otherwise write.
        const sys = ctx.kernel.context(ctx.store, SYSTEM_ACTOR);
        const title = `Suspicious mail: ${i.subject}`.slice(0, 200);
        const description = [`From: ${i.from || "—"}`, `Subject: ${i.subject}`, "", i.text].join("\n").trim();
        const by = ctx.actor!.displayName;
        const incident = ctx.kernel.isEnabled("incidents");
        const row = incident
          ? await sys.call<Row>("incident.create", {
              title,
              description,
              detected_at: nowIso(),
              category: "phishing",
              severity: "low",
              status: "new",
              source: by,
            })
          : await sys.call<Row>("tasks.create", { title, description: `Reported by ${by}\n${description}` });
        await ctx.audit("phishing.report", incident ? "incident" : "task", row.id, { title });
        return { training: false as const };
      },
    }),
    defineOp({
      name: "phishing.inbox",
      method: "POST",
      path: "/phishing/demo-inbox",
      mutates: false,
      summary: "The demo's pretend inbox: the training mails the current person got",
      input: z.object({}),
      async handler(ctx) {
        if (ctx.kernel.runtime !== "local") throw notFound("Inbox");
        const out = [];
        for (const m of await mails(ctx).list({ user_id: ctx.actor!.userId, sent_at: { ne: null } })) {
          const r = await round(ctx, m.round_id);
          const { signs: _signs, ...mail } = await reveal(ctx, r, m.user_id);
          out.push({ ...mail, token: m.token, sentAt: m.sent_at });
        }
        return out.sort((a, b) => String(b.sentAt).localeCompare(String(a.sentAt)));
      },
    }),
  ],
  async reviewInputs(ctx) {
    const items = [];
    for (const r of await rounds(ctx).list(
      { status: "finished" },
      { orderBy: [{ column: "finished_at", direction: "desc" }], limit: 5 },
    )) {
      const t = await totals(ctx, r.id);
      if (t.sent >= SMALL_ROUND)
        items.push({
          label: r.title,
          value: `${t.sent} got it, ${t.clicked} clicked, ${t.reported} reported`,
          href: "/phishing",
        });
    }
    return items.length ? [{ key: "d_awareness", title: "Phishing training", items }] : [];
  },
};
export default phishingModule;

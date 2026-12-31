/**
 * The mail server Fathom sends through.
 *
 * Precedence: settings saved by an administrator (Admin → Mail) > the installation's own (SMTP_URL and NOTIFY_EMAIL_*,
 * passed in with the "mail" kernel service) > none, and then nothing is sent. The password goes in and never comes out
 * again: not in an answer, the audit log or an export.
 */
import { z } from "zod";
import { defineOp, type Kernel, type OpContext } from "./kernel.js";
import type { Row, Store } from "./store.js";
import type { UserRow } from "./ops/system.js";
import { AppError } from "./util.js";

export const MAIL_SECURITY = ["starttls", "tls", "auto"] as const;

export interface MailSettings {
  host: string;
  port: number;
  /** "starttls": encrypted after connecting, or not at all; "tls": from the start; "auto": when the server can. */
  security: (typeof MAIL_SECURITY)[number];
  /** Accept a certificate nobody vouches for (a mail server on the own network). */
  allowUntrusted: boolean;
  username: string;
  password: string;
  /** The sender: "isms@example.com" or "Fathom <isms@example.com>". */
  from: string;
  /** Always receive notifications (a security mailbox). */
  notifyTo: string[];
}

export interface OutgoingMail {
  /** Instead of the sender in the settings. */
  from?: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Kernel service "mail": what only the runtime can do. Absent where nothing can be sent (the in-browser demo). */
export interface MailRuntime {
  /** The installation's own settings, from its environment. */
  defaults: MailSettings | null;
  /** The address people open Fathom at (PUBLIC_URL). */
  publicUrl: string | null;
  deliver(server: MailSettings, mail: OutgoingMail): Promise<unknown>;
  /** Encrypts the password for the database, where the installation has a key for it. */
  seal(secret: string): string;
  /** The password again; null when the key is not the one it was sealed with. */
  open(sealed: string): string | null;
  /** Whether seal() encrypts. */
  sealed: boolean;
}

interface MailRow extends Row {
  host: string;
  port: number;
  security: MailSettings["security"];
  allow_untrusted: boolean;
  username: string | null;
  password: string | null;
  from_address: string;
  notify_to: string[] | null;
  address: string | null;
}
const MAIL_ID = "mail";
const saved = (store: Store) => store.table<MailRow>("mail_settings").get(MAIL_ID);

/** The settings in use, or null when mail is not set up (or its password can no longer be read). */
export async function mailSettings(kernel: Kernel, store = kernel.store): Promise<MailSettings | null> {
  const runtime = kernel.service<MailRuntime>("mail");
  if (!runtime) return null;
  const row = await saved(store);
  if (!row) return runtime.defaults;
  const password = row.password ? runtime.open(row.password) : "";
  if (password === null) return null;
  return {
    host: row.host,
    port: row.port,
    security: row.security,
    allowUntrusted: !!row.allow_untrusted,
    username: row.username ?? "",
    password,
    from: row.from_address,
    notifyTo: row.notify_to ?? [],
  };
}

/** Where people open Fathom, without a slash at the end: for links in mail. Null when nobody said. */
export async function publicAddress(kernel: Kernel, store = kernel.store): Promise<string | null> {
  return (await saved(store))?.address ?? kernel.service<MailRuntime>("mail")?.publicUrl ?? null;
}

/** Sends one mail. Call it outside a transaction: a mail server can take its time. */
export async function deliverMail(kernel: Kernel, mail: OutgoingMail): Promise<void> {
  const settings = await mailSettings(kernel);
  if (!settings) throw new AppError("mail_not_set_up", "Mail is not set up (Admin → Mail)", 409);
  await kernel.service<MailRuntime>("mail")!.deliver(settings, mail);
}

/** The bare address in "Name <a@b.c>" or "a@b.c", or null when there is none. */
export function bareAddress(from: string): string | null {
  const a = (/<([^<>]*)>\s*$/.exec(from)?.[1] ?? from).trim();
  return z.email().safeParse(a).success ? a.toLowerCase() : null;
}

const oneLine = z
  .string()
  .trim()
  .max(200)
  .regex(/^\P{Cc}*$/u, "Must be one line");
const mailInput = z.object({
  host: oneLine.regex(/^[A-Za-z0-9.:_-]+$/, "Only the server's name, such as smtp.example.com"),
  port: z.number().int().min(1).max(65535),
  security: z.enum(MAIL_SECURITY),
  allowUntrusted: z.boolean().default(false),
  username: oneLine.default(""),
  /** Left out: keep the one there is. Empty: none. */
  password: z.string().max(1000).optional(),
  from: oneLine.refine((v) => bareAddress(v) !== null, "Must be an email address, or Name <address>"),
  notifyTo: z.array(z.email()).max(20).default([]),
  address: z
    .string()
    .trim()
    .max(200)
    .regex(/^https?:\/\/[^\s/?#@]+(\/[^\s?#]*)?$/, "Must look like https://isms.example.com")
    .transform((v) => v.replace(/\/+$/, ""))
    .nullable()
    .default(null),
});

async function view(ctx: OpContext) {
  const runtime = ctx.kernel.service<MailRuntime>("mail");
  const row = await saved(ctx.store);
  const s = await mailSettings(ctx.kernel, ctx.store);
  const from = row ?? null;
  return {
    /** False in the demo, which cannot send. */
    available: !!runtime,
    source: from ? "saved" : s ? "environment" : "none",
    /** The installation has settings of its own to go back to. */
    hasDefaults: !!runtime?.defaults,
    host: from?.host ?? s?.host ?? "",
    port: from?.port ?? s?.port ?? 587,
    security: from?.security ?? s?.security ?? "starttls",
    allowUntrusted: !!(from?.allow_untrusted ?? s?.allowUntrusted),
    username: from?.username ?? s?.username ?? "",
    from: from?.from_address ?? s?.from ?? "",
    notifyTo: from?.notify_to ?? s?.notifyTo ?? [],
    address: await publicAddress(ctx.kernel, ctx.store),
    hasPassword: !!(from ? from.password : s?.password),
    /** The key changed since the password was saved: it must be typed again. */
    passwordLost: !!from && !s && !!runtime,
    encrypted: !!runtime?.sealed,
  };
}

export const mailOps = [
  defineOp({
    name: "mail.get",
    method: "GET",
    path: "/mail",
    permission: "admin.org",
    summary: "The mail server Fathom sends through (without its password)",
    input: z.object({}),
    handler: view,
  }),
  defineOp({
    name: "mail.update",
    method: "PUT",
    path: "/mail",
    permission: "admin.org",
    input: mailInput,
    async handler(ctx, { password, ...i }) {
      const runtime = ctx.kernel.service<MailRuntime>("mail");
      if (!runtime) throw new AppError("not_supported", "The demo cannot send mail", 400);
      const before = await view(ctx);
      const row = await saved(ctx.store);
      // A kept password only goes to the server it was typed for, and never over a weaker connection.
      const sameServer =
        !!row &&
        row.host === i.host &&
        row.port === i.port &&
        row.security === i.security &&
        !!row.allow_untrusted === i.allowUntrusted &&
        (row.username ?? "") === i.username;
      if (password === undefined && before.hasPassword && !sameServer)
        throw new AppError("password_needed", "Type the password again: the mail server changed", 400);
      const values = {
        host: i.host,
        port: i.port,
        security: i.security,
        allow_untrusted: i.allowUntrusted,
        username: i.username || null,
        password: password === undefined ? (row?.password ?? null) : password ? runtime.seal(password) : null,
        from_address: i.from,
        notify_to: i.notifyTo,
        address: i.address,
      };
      const table = ctx.store.table<MailRow>("mail_settings");
      if (row) await table.update(MAIL_ID, ctx.stamp(values));
      else await table.insert(ctx.stamp({ id: MAIL_ID, ...values } as MailRow, true));
      await ctx.audit("mail.update", "organization", null, {
        host: i.host,
        port: i.port,
        security: i.security,
        allowUntrusted: i.allowUntrusted,
        username: i.username,
        from: i.from,
        notifyTo: i.notifyTo,
        address: i.address,
        passwordChanged: password !== undefined,
      });
      return view(ctx);
    },
  }),
  defineOp({
    name: "mail.reset",
    method: "DELETE",
    path: "/mail",
    permission: "admin.org",
    summary: "Forget the saved mail server; the installation's own settings apply again",
    input: z.object({}),
    async handler(ctx) {
      await ctx.store.table("mail_settings").delete(MAIL_ID);
      await ctx.audit("mail.reset", "organization", null);
      return view(ctx);
    },
  }),
  defineOp({
    name: "mail.test",
    method: "POST",
    path: "/mail/test",
    permission: "admin.org",
    summary: "Send a test mail to yourself",
    mutates: false, // talks to the mail server: not while holding a transaction
    input: z.object({}),
    async handler(ctx) {
      const me = await ctx.store.table<UserRow>("app_user").get(ctx.actor!.userId);
      if (!me) throw new AppError("not_found", "User not found", 404);
      try {
        await deliverMail(ctx.kernel, {
          to: me.email,
          subject: "Test mail",
          text: "The mail settings work: this is the test mail you asked for.",
        });
      } catch (e) {
        if (e instanceof AppError) throw e;
        throw new AppError("mail_failed", (e as Error).message, 502);
      }
      await ctx.audit("mail.test", "organization", null, { to: me.email });
      return { to: me.email };
    },
  }),
];

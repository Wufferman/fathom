/** The kernel's "mail" service on the server: sends over SMTP and keeps the saved password encrypted. */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { MailRuntime } from "@fathom/core";
import type { ServerConfig } from "./config.js";
import { sendMail } from "./mail.js";

const PLAIN = "plain:";
const SEALED = "v1:";

/** AES-256-GCM with a key from SECRET_KEY. Without one the password is stored as it is, and says so. */
export function sealer(secretKey: string | null): Pick<MailRuntime, "seal" | "open" | "sealed"> {
  // SECRET_KEY is random and long (the configuration asks for it), so one hash makes a key of it.
  const key = secretKey ? createHash("sha256").update(`fathom mail password ${secretKey}`).digest() : null;
  return {
    sealed: !!key,
    seal(secret) {
      if (!key) return PLAIN + secret;
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, iv);
      const data = Buffer.concat([c.update(secret, "utf8"), c.final()]);
      return SEALED + Buffer.concat([iv, c.getAuthTag(), data]).toString("base64");
    },
    open(sealed) {
      if (sealed.startsWith(PLAIN)) return sealed.slice(PLAIN.length);
      if (!key || !sealed.startsWith(SEALED)) return null;
      const b = Buffer.from(sealed.slice(SEALED.length), "base64");
      try {
        const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12), { authTagLength: 16 });
        d.setAuthTag(b.subarray(12, 28));
        return d.update(b.subarray(28), undefined, "utf8") + d.final("utf8");
      } catch {
        return null;
      }
    },
  };
}

export function mailService(cfg: Pick<ServerConfig, "notify" | "publicUrl" | "secretKey">): MailRuntime {
  return {
    defaults: cfg.notify.mail,
    publicUrl: cfg.publicUrl,
    deliver: (server, mail) => sendMail(server, { ...mail, from: mail.from ?? server.from }, 20_000),
    ...sealer(cfg.secretKey),
  };
}

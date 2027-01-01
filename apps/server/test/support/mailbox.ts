import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSecureContext, TLSSocket } from "node:tls";
import { pathToFileURL } from "node:url";

/** A mail as it came in, with the envelope: who the server was told it is from and for. */
export interface Received {
  from: string;
  to: string[];
  raw: string;
}

/**
 * A mail server for tests that keeps every mail and delivers none. It is strict, as the real ones are: it takes mail only
 * over an encrypted connection (STARTTLS) after signing in, and refuses lines that are too long or end wrongly. Over HTTP
 * it lists the mails as JSON.
 */
export async function startMailbox(opts: {
  port?: number;
  httpPort?: number;
  username: string;
  password: string;
}) {
  const dir = mkdtempSync(join(tmpdir(), "mailbox-"));
  const [key, cert] = [join(dir, "key.pem"), join(dir, "cert.pem")];
  const subject = ["-subj", "/CN=localhost", "-days", "2"];
  execFileSync(
    "openssl",
    ["req", "-x509", "-newkey", "rsa:2048", "-nodes", ...subject, "-keyout", key, "-out", cert],
    { stdio: "ignore" },
  );
  const secureContext = createSecureContext({ key: readFileSync(key), cert: readFileSync(cert) });
  rmSync(dir, { recursive: true });

  const mails: Received[] = [];
  const talk = (socket: Socket, secure: boolean) => {
    const say = (s: string) => socket.write(`${s}\r\n`);
    let buffer = "";
    let signedIn = false;
    let mail: Received | null = null;
    let data: string[] | null = null;
    if (!secure) say("220 mailbox ESMTP");
    socket.on("error", () => undefined);
    socket.on("data", function read(chunk: Buffer) {
      buffer += chunk.toString("latin1");
      for (let i: number; (i = buffer.indexOf("\r\n")) >= 0;) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        if (/[\r\n]/.test(line) || line.length > 998) return void socket.end("500 bad line\r\n");
        if (data) {
          if (line !== ".") {
            data.push(line.startsWith(".") ? line.slice(1) : line);
            continue;
          }
          mails.push({ ...mail!, raw: data.join("\r\n") });
          data = mail = null;
          say("250 kept");
        } else if (/^EHLO \S+$/i.test(line)) {
          say("250-mailbox");
          say(secure ? "250 AUTH PLAIN" : "250 STARTTLS");
        } else if (/^STARTTLS$/i.test(line) && !secure) {
          socket.removeListener("data", read);
          say("220 go ahead");
          return talk(new TLSSocket(socket, { isServer: true, secureContext }), true);
        } else if (/^QUIT$/i.test(line)) socket.end("221 bye\r\n");
        else if (!secure) say("530 encrypt first");
        else if (/^AUTH PLAIN /i.test(line)) {
          const given = Buffer.from(line.slice(11), "base64").toString();
          signedIn = given === `\0${opts.username}\0${opts.password}`;
          say(signedIn ? "235 welcome" : "535 wrong user name or password");
        } else if (!signedIn) say("530 sign in first");
        else if (/^MAIL FROM:<[^<>\s]+@[^<>\s]+>/i.test(line)) {
          mail = { from: line.slice(11, line.indexOf(">")), to: [], raw: "" };
          say("250 ok");
        } else if (mail && /^RCPT TO:<[^<>\s]+@[^<>\s]+>/i.test(line)) {
          mail.to.push(line.slice(9, line.indexOf(">")));
          say("250 ok");
        } else if (mail?.to.length && /^DATA$/i.test(line)) {
          data = [];
          say("354 go on");
        } else say("503 not now");
      }
    });
  };
  const smtp = createServer((s) => talk(s, false));
  const http = createHttp((_, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(mails));
  });
  await new Promise<void>((done) => smtp.listen(opts.port ?? 0, "127.0.0.1", done));
  await new Promise<void>((done) => http.listen(opts.httpPort ?? 0, "127.0.0.1", done));
  return {
    mails,
    port: (smtp.address() as AddressInfo).port,
    httpPort: (http.address() as AddressInfo).port,
    close: () => {
      smtp.close();
      http.close();
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { MAILBOX_PORT, MAILBOX_HTTP_PORT, MAILBOX_USER = "isms", MAILBOX_PASSWORD = "s3cret" } = process.env;
  const box = await startMailbox({
    port: Number(MAILBOX_PORT ?? 4177),
    httpPort: Number(MAILBOX_HTTP_PORT ?? 4178),
    username: MAILBOX_USER,
    password: MAILBOX_PASSWORD,
  });
  console.log(`mailbox: mail on ${box.port}, what came in on http://localhost:${box.httpPort}`);
}

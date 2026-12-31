import { describe, expect, it } from "vitest";
import { readConfig } from "../src/config.js";
import { createRuntime } from "../src/runtime.js";
import type { Notifier, OutgoingMail } from "@fathom/core";
import { ServerNotifier, webhookBody, webhookFormatFor } from "../src/notify.js";

const note = {
  title: "2 new vulnerabilities to triage",
  lines: ["[high] CVE-1 in a", "[critical] CVE-2 in b"],
  href: "/vulnerabilities/watch",
  severity: "critical" as const,
  to: ["owner@example.com"],
};

describe("notifications", () => {
  it("chooses the webhook format from the URL", () => {
    expect(webhookFormatFor("https://hooks.slack.com/services/x")).toBe("slack");
    expect(webhookFormatFor("https://prod-01.westeurope.logic.azure.com/workflows/x")).toBe("teams");
    expect(webhookFormatFor("https://ntfy.example.com/isms")).toBe("generic");
    expect(webhookFormatFor("https://ntfy.example.com/isms", "slack")).toBe("slack");
  });

  it("renders Slack, Teams and generic bodies with an absolute link", () => {
    const slack = webhookBody(note, "slack", "Fathom", "https://isms.example.com") as { text: string };
    expect(slack.text).toContain("*2 new vulnerabilities to triage*");
    expect(slack.text).toContain("<https://isms.example.com/vulnerabilities/watch|Open in Fathom>");
    const teams = JSON.stringify(webhookBody(note, "teams", "Fathom", null));
    expect(teams).toContain("AdaptiveCard");
    expect(teams).not.toContain("Action.OpenUrl"); // without PUBLIC_URL there is no link to open
    expect(webhookBody(note, "generic", "Fathom", null)).toMatchObject({
      title: note.title,
      severity: "critical",
      url: null,
    });
    const long = webhookBody(
      { ...note, lines: Array.from({ length: 30 }, (_, i) => `line ${i}`) },
      "slack",
      "F",
      null,
    ) as { text: string };
    expect(long.text).toContain("… and 10 more");
  });

  it("sends to the webhook and by e-mail to the mailbox and the owners", async () => {
    const posts: { url: string; body: string }[] = [];
    const mails: OutgoingMail[] = [];
    const n = new ServerNotifier(
      {
        webhookUrl: "https://hooks.slack.com/services/x",
        webhookFormat: "slack",
        mail: null,
      },
      {
        productName: "Fathom",
        publicUrl: async () => "https://isms.example.com",
        mail: async () => ({ notifyTo: ["security@example.com"] }),
        fetch: (async (url: string, init: RequestInit) => {
          posts.push({ url, body: String(init.body) });
          return new Response("ok");
        }) as unknown as typeof fetch,
        sendMail: async (m) => void mails.push(m),
      },
    );
    expect(await n.channels()).toEqual(["webhook", "email"]);
    await n.notify(note);
    expect(posts).toHaveLength(1);
    expect(mails[0]).toMatchObject({
      to: "security@example.com, owner@example.com",
      subject: "[Fathom] 2 new vulnerabilities to triage",
    });
    expect(String(mails[0]!.text)).toContain("Open: https://isms.example.com/vulnerabilities/watch");
  });

  it("still e-mails when the webhook fails, then reports the failure", async () => {
    const mails: OutgoingMail[] = [];
    const n = new ServerNotifier(
      {
        webhookUrl: "https://hooks.slack.com/services/x",
        webhookFormat: "slack",
        mail: null,
      },
      {
        productName: "Fathom",
        publicUrl: async () => null,
        mail: async () => ({ notifyTo: ["security@example.com"] }),
        fetch: (async () => new Response("no", { status: 500 })) as unknown as typeof fetch,
        sendMail: async (m) => void mails.push(m),
      },
    );
    await expect(n.notify(note)).rejects.toThrow("Webhook answered 500");
    expect(mails).toHaveLength(1);
  });
});

describe("configuration for archlens, the NVD and notifications", () => {
  it("reads and validates the variables", () => {
    const c = readConfig({
      ARCHLENS_URL: "https://arch.example.com/",
      ARCHLENS_TOKEN: "t",
      ARCHLENS_LANDSCAPES: "Shop, Platform",
      NOTIFY_WEBHOOK_URL: "https://hooks.slack.com/services/x",
      SMTP_URL: "smtp://u:p@mail:587",
      NOTIFY_EMAIL_FROM: "isms@example.com",
      NOTIFY_EMAIL_TO: "a@example.com,b@example.com",
      NVD_API_KEY: "k",
    });
    expect(c.archlens).toEqual({
      url: "https://arch.example.com",
      token: "t",
      landscapes: ["Shop", "Platform"],
    });
    expect(c.notify).toMatchObject({
      webhookFormat: "slack",
      mail: {
        host: "mail",
        port: 587,
        security: "auto",
        username: "u",
        password: "p",
        from: "isms@example.com",
        notifyTo: ["a@example.com", "b@example.com"],
      },
    });
    expect(c.vulnNvd).toBe(true);
    expect(c.nvdApiKey).toBe("k");
    expect(readConfig({}).archlens).toBeNull();
    expect(() => readConfig({ ARCHLENS_URL: "http://archlens:8080" })).toThrow(/ARCHLENS_ALLOW_HTTP/);
    expect(
      readConfig({ ARCHLENS_URL: "http://archlens:8080", ARCHLENS_ALLOW_HTTP: "true" }).archlens?.url,
    ).toBe("http://archlens:8080");
    expect(() => readConfig({ NOTIFY_WEBHOOK_URL: "http://x" })).toThrow(/https/);
    expect(() => readConfig({ SMTP_URL: "smtp://mail:25" })).toThrow(/NOTIFY_EMAIL_FROM/);
    expect(() => readConfig({ SECRET_KEY: "short" })).toThrow(/SECRET_KEY/);
  });

  it("provides the archlens source and the notifier as kernel services", async () => {
    const rt = await createRuntime(
      readConfig({
        DB_URL: "sqlite::memory:",
        ARCHLENS_URL: "https://arch.example.com",
        NOTIFY_WEBHOOK_URL: "https://hooks.slack.com/services/x",
      }),
      () => undefined,
    );
    try {
      expect(rt.kernel.service<{ id: string }>("sbomSource")?.id).toBe("archlens");
      expect(await rt.kernel.service<Notifier>("notifier")?.channels()).toEqual(["webhook"]);
      expect(rt.kernel.service<{ name: string }>("vulnFeed")?.name).toBe("OSV.dev + CISA KEV + NVD");
    } finally {
      await rt.close();
    }
  }, 60000);
});

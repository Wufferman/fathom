import type { MailSettings, Notification, Notifier, OutgoingMail } from "@fathom/core";

export type WebhookFormat = "slack" | "teams" | "generic";

export interface NotifyConfig {
  webhookUrl: string | null;
  webhookFormat: WebhookFormat;
  /** The mail server from SMTP_URL and NOTIFY_EMAIL_*; an administrator can set another in Admin → Mail. */
  mail: MailSettings | null;
}

/** Pick the webhook body format from the URL when it is not set explicitly. */
export function webhookFormatFor(url: string, explicit?: string): WebhookFormat {
  if (explicit === "slack" || explicit === "teams" || explicit === "generic") return explicit;
  const host = new URL(url).hostname;
  if (host === "hooks.slack.com" || /(^|\.)mattermost\./.test(host) || host === "discord.com") return "slack";
  if (/\.webhook\.office\.com$|\.logic\.azure\.com$|\.powerplatform\.com$/.test(host)) return "teams";
  return "generic";
}

const MAX_LINES = 20;
/** An absolute link, or null: without PUBLIC_URL an in-app path cannot be opened from a chat or a mail. */
const absolute = (href: string | undefined, publicUrl: string | null) => {
  const u = href && publicUrl && href.startsWith("/") ? `${publicUrl}${href}` : href;
  return u && /^https?:\/\//.test(u) ? u : null;
};
const ICON = { info: "ℹ️", warning: "⚠️", critical: "🚨" } as const;

/** The JSON body for a chat webhook. Exported for tests. */
export function webhookBody(
  n: Notification,
  format: WebhookFormat,
  productName: string,
  publicUrl: string | null,
): unknown {
  const link = absolute(n.href, publicUrl);
  const lines = n.lines.slice(0, MAX_LINES);
  const more = n.lines.length - lines.length;
  if (format === "slack") {
    const text = [
      `${ICON[n.severity]} *${n.title}*`,
      ...lines.map((l) => `• ${l}`),
      ...(more > 0 ? [`… and ${more} more`] : []),
      ...(link ? [`<${link}|Open in ${productName}>`] : []),
    ].join("\n");
    return { text, content: text }; // Slack/Mattermost read `text`, Discord `content`
  }
  if (format === "teams")
    // Power Automate "Workflows" webhooks take an Adaptive Card in a message envelope.
    return {
      type: "message",
      attachments: [
        {
          contentType: "application/vnd.microsoft.card.adaptive",
          content: {
            $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
            type: "AdaptiveCard",
            version: "1.4",
            body: [
              {
                type: "TextBlock",
                text: `${ICON[n.severity]} ${n.title}`,
                weight: "Bolder",
                size: "Medium",
                wrap: true,
              },
              ...lines.map((l) => ({ type: "TextBlock", text: `• ${l}`, wrap: true, spacing: "None" })),
              ...(more > 0 ? [{ type: "TextBlock", text: `… and ${more} more`, isSubtle: true }] : []),
            ],
            actions: link ? [{ type: "Action.OpenUrl", title: `Open in ${productName}`, url: link }] : [],
          },
        },
      ],
    };
  return { source: productName, title: n.title, severity: n.severity, lines: n.lines, url: link };
}

/** Chat webhook and/or e-mail. A failing channel does not stop the other; the first error is rethrown. */
export class ServerNotifier implements Notifier {
  constructor(
    private readonly cfg: NotifyConfig,
    private readonly opts: {
      productName: string | (() => Promise<string> | string);
      publicUrl: () => Promise<string | null>;
      /** The mail settings in use now, or null. */
      mail: () => Promise<Pick<MailSettings, "notifyTo"> | null>;
      sendMail: (mail: OutgoingMail) => Promise<unknown>;
      fetch?: typeof fetch;
    },
  ) {}

  async channels(): Promise<string[]> {
    return [...(this.cfg.webhookUrl ? ["webhook"] : []), ...((await this.opts.mail()) ? ["email"] : [])];
  }

  async notify(n: Notification): Promise<void> {
    const product =
      typeof this.opts.productName === "string" ? this.opts.productName : await this.opts.productName();
    const publicUrl = await this.opts.publicUrl();
    const mail = await this.opts.mail();
    const errors: Error[] = [];
    if (this.cfg.webhookUrl) {
      try {
        const res = await (this.opts.fetch ?? fetch)(this.cfg.webhookUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(webhookBody(n, this.cfg.webhookFormat, product, publicUrl)),
          redirect: "error",
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) throw new Error(`Webhook answered ${res.status}`);
      } catch (e) {
        errors.push(e as Error);
      }
    }
    const to = [...new Set([...(mail?.notifyTo ?? []), ...(n.to ?? [])])];
    if (mail && to.length) {
      const link = absolute(n.href, publicUrl);
      try {
        await this.opts.sendMail({
          to: to.join(", "),
          subject: `[${product}] ${n.title}`,
          text: [
            n.title,
            "",
            ...n.lines.map((l) => `- ${l}`),
            ...(link ? ["", `Open: ${link}`] : []),
            "",
            `Sent by ${product}. Change who receives these in its configuration.`,
          ].join("\n"),
        });
      } catch (e) {
        errors.push(e as Error);
      }
    }
    if (errors.length) throw errors[0]!;
  }
}

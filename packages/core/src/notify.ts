/**
 * Notifications to people outside the app (chat webhook, e-mail). The runtime provides an
 * implementation as kernel service "notifier"; without one nothing is sent. Modules describe what
 * happened; the notifier decides how it looks in each channel.
 */
export interface Notification {
  /** One line, e.g. "2 new critical vulnerabilities". */
  title: string;
  /** Short lines, most important first (at most ~20 are shown). */
  lines: string[];
  /** Link to open in the app (absolute when the runtime knows its public URL). */
  href?: string;
  severity: "info" | "warning" | "critical";
  /** Extra e-mail recipients for this message (e.g. the owners of the affected components). */
  to?: string[];
}

export interface Notifier {
  /** Channels in use, e.g. ["webhook", "email"]; empty when nothing is configured. */
  readonly channels: string[];
  notify(n: Notification): Promise<void>;
}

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
  /** Channels in use, e.g. ["webhook", "email"]; empty when nothing is configured. Asked each time: an administrator can
   * set up mail while Fathom runs. */
  channels(): Promise<string[]>;
  notify(n: Notification): Promise<void>;
}

/**
 * Where modules report things that happened, for other systems to react to (kernel service "events"). The runtime
 * provides it when the installation is connected to a parent application such as Atrium; modules must tolerate its
 * absence. `type` is the module's own short name for the event, such as "cve.matched".
 */
export interface EventSink {
  emit(
    type: string,
    data: Record<string, unknown>,
    options?: { subject?: string; id?: string },
  ): Promise<void>;
}

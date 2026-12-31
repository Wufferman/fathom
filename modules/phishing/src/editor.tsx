import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Tabs, Textarea } from "@fathom/ui";
import {
  BASE_STYLE,
  LOOKS,
  cleanHtml,
  escapeHtml,
  layOut,
  parseHtml,
  textOf,
  type Look,
  type Node,
} from "./html.js";
import { marked, type Sign } from "./message.js";

/** Builds the page's elements from the cleaned tree: a mail's HTML never goes into the page as HTML. */
function build(nodes: Node[], doc: Document, signs: Sign[], onLink?: () => void): globalThis.Node[] {
  return nodes.flatMap((n): globalThis.Node[] => {
    if (typeof n === "string")
      return marked(n, signs).map((x) => {
        if (x.sign === null) return doc.createTextNode(x.text);
        const mark = doc.createElement("mark");
        mark.title = signs[x.sign]!.why;
        mark.style.cssText = "background:#fde68a;color:#451a03;border-radius:3px;padding:0 2px";
        const number = doc.createElement("sup");
        number.textContent = String(x.sign + 1);
        number.style.cssText = "margin-left:2px;font-weight:bold;font-size:11px;line-height:0";
        mark.append(x.text, number);
        return mark;
      });
    const e = doc.createElement(n.tag);
    for (const [k, v] of Object.entries(n.attrs)) e.setAttribute(k, v);
    if (n.tag === "a") {
      e.style.color = "#1d4ed8";
      e.style.textDecoration = "underline";
      if (onLink) {
        e.setAttribute("role", "button");
        e.tabIndex = 0;
        e.style.cursor = "pointer";
        e.addEventListener("click", onLink);
        e.addEventListener("keydown", (k) => k.key === "Enter" && onLink());
      }
    }
    for (const [k, v] of Object.entries(n.style)) e.style.setProperty(k, v);
    e.append(...build(n.children, doc, signs, onLink));
    return [e];
  });
}

/** A styled mail, apart from the app's own styling, on white as mail programs show it. */
export function StyledMail({ html, signs, onLink }: { html: string; signs: Sign[]; onLink?: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const click = useRef(onLink);
  click.current = onLink;
  const clickable = !!onLink;
  useLayoutEffect(() => {
    const shadow = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: "open" });
    const body = document.createElement("div");
    body.style.cssText = `${BASE_STYLE};background:#ffffff;padding:16px;overflow:auto;overflow-wrap:anywhere`;
    body.append(
      ...build(parseHtml(html).nodes, document, signs, clickable ? () => click.current?.() : undefined),
    );
    shadow.replaceChildren(body);
  }, [html, signs, clickable]);
  return <div ref={host} />;
}

const COLOURS = ["#222222", "#6b7280", "#b91c1c", "#c2410c", "#15803d", "#1f5fa8", "#6d28d9"];
const BUTTON_STYLE =
  "display:inline-block;background-color:#1f5fa8;color:#ffffff;font-weight:bold;text-decoration:none;padding:10px 20px;border-radius:4px";

/** Writing with a toolbar. In a frame, so that the mail looks like a mail and not like the app. */
function DesignEditor({ html, onChange }: { html: string; onChange: (html: string) => void }) {
  const { t } = useTranslation();
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef<Document | null>(null);
  const change = useRef(onChange);
  change.current = onChange;

  const emit = () => change.current(cleanHtml(frame.current!.contentDocument!.body.innerHTML));
  const setUp = () => {
    const doc = frame.current?.contentDocument;
    // Some browsers replace the frame's first document when it has loaded.
    if (!doc?.body || ready.current === doc) return;
    ready.current = doc;
    const body = doc.body;
    body.style.cssText = `${BASE_STYLE};margin:0;padding:16px;min-height:calc(100vh - 32px);outline:none;overflow-wrap:anywhere`;
    body.contentEditable = "true";
    body.setAttribute("role", "textbox");
    body.setAttribute("aria-multiline", "true");
    body.setAttribute("aria-label", t("phishing.text"));
    body.replaceChildren(...build(parseHtml(html).nodes, doc, []));
    doc.execCommand("defaultParagraphSeparator", false, "p");
    doc.addEventListener("input", emit);
    // Only what a mail may hold comes in, whatever is on the clipboard.
    doc.addEventListener("paste", (e) => {
      e.preventDefault();
      const rich = e.clipboardData?.getData("text/html");
      if (rich) doc.execCommand("insertHTML", false, cleanHtml(rich));
      else doc.execCommand("insertText", false, e.clipboardData?.getData("text/plain") ?? "");
    });
    doc.addEventListener("drop", (e) => e.preventDefault());
  };
  // Once: afterwards the frame holds the mail, and writes it back.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(setUp, []);

  const run = (command: string, value?: string) => {
    const doc = frame.current!.contentDocument!;
    doc.body.focus();
    doc.execCommand(command, false, value);
    emit();
  };
  const link = (style: string) => {
    const words =
      frame.current!.contentDocument!.getSelection()?.toString().trim() || t("phishing.linkWords");
    run("insertHTML", `<a href="#"${style && ` style="${style}"`}>${escapeHtml(words)}</a>&nbsp;`);
  };
  const tool = (label: string, content: React.ReactNode, action: () => void) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      className="flex h-8 min-w-8 items-center justify-center rounded px-2 text-sm hover:bg-subtle"
      onMouseDown={(e) => e.preventDefault()}
      onClick={action}
    >
      {content}
    </button>
  );
  return (
    <div className="overflow-hidden rounded-md border border-line">
      <div
        role="toolbar"
        aria-label={t("phishing.styling")}
        className="flex flex-wrap items-center gap-0.5 border-b border-line bg-surface p-1"
      >
        {tool(t("phishing.bold"), <b>B</b>, () => run("bold"))}
        {tool(t("phishing.italic"), <i>I</i>, () => run("italic"))}
        {tool(t("phishing.underline"), <u>U</u>, () => run("underline"))}
        <select
          aria-label={t("phishing.textStyle")}
          title={t("phishing.textStyle")}
          className="h-8 rounded border border-line bg-surface px-1 text-sm"
          value=""
          onChange={(e) => run("formatBlock", e.target.value)}
        >
          <option value="" disabled>
            {t("phishing.textStyle")}
          </option>
          <option value="p">{t("phishing.style_p")}</option>
          <option value="h1">{t("phishing.style_h1")}</option>
          <option value="h3">{t("phishing.style_h3")}</option>
        </select>
        <select
          aria-label={t("phishing.colour")}
          title={t("phishing.colour")}
          className="ml-1 h-8 rounded border border-line bg-surface px-1 text-sm"
          value=""
          onChange={(e) => run("foreColor", e.target.value)}
        >
          <option value="" disabled>
            {t("phishing.colour")}
          </option>
          {COLOURS.map((c) => (
            <option key={c} value={c} style={{ color: c, background: "#ffffff" }}>
              ● {t(`phishing.colour_${c.slice(1)}`)}
            </option>
          ))}
        </select>
        {tool(t("phishing.alignLeft"), "⇤", () => run("justifyLeft"))}
        {tool(t("phishing.alignCentre"), "↔", () => run("justifyCenter"))}
        {tool(t("phishing.list"), "☰", () => run("insertUnorderedList"))}
        {tool(t("phishing.addLink"), t("phishing.link"), () => link(""))}
        {tool(t("phishing.addButton"), t("phishing.button"), () => link(BUTTON_STYLE))}
      </div>
      <iframe
        ref={frame}
        title={t("phishing.text")}
        onLoad={setUp}
        className="block h-96 w-full resize-y bg-white"
      />
    </div>
  );
}

/** The mail's text: styled with a toolbar or as HTML, and the plain text for programs that show no styling. */
export function MailEditor({
  html,
  body,
  ownText,
  onChange,
}: {
  html: string;
  body: string;
  ownText: boolean;
  onChange: (v: { html?: string; body?: string; ownText?: boolean }) => void;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"design" | "html" | "text">("design");
  /** Counts what changed the mail from outside the design editor, which then starts again. */
  const [version, setVersion] = useState(0);
  const [source, setSource] = useState("");
  const removed = tab === "html" ? parseHtml(source).removed : [];
  return (
    <div className="space-y-2">
      <Tabs
        value={tab}
        onChange={(x) => {
          setSource(html);
          setTab(x);
        }}
        items={(["design", "html", "text"] as const).map((x) => ({
          value: x,
          label: t(`phishing.tab_${x}`),
        }))}
      />
      {tab === "design" && (
        <>
          <DesignEditor key={version} html={html} onChange={(x) => onChange({ html: x })} />
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-faint">
            {t("phishing.look")}
            {LOOKS.map((look: Look) => (
              <Button
                key={look}
                size="sm"
                onClick={(e) => {
                  e.preventDefault();
                  if (!confirm(t("phishing.lookConfirm"))) return;
                  onChange({ html: layOut(textOf(parseHtml(html).nodes), look) });
                  setVersion(version + 1);
                }}
              >
                {t(`phishing.look_${look}`)}
              </Button>
            ))}
          </div>
          <p className="text-xs text-ink-faint">{t("phishing.textHelp")}</p>
        </>
      )}
      {tab === "html" && (
        <>
          <Textarea
            aria-label={t("phishing.tab_html")}
            rows={18}
            spellCheck={false}
            className="font-mono text-xs"
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              onChange({ html: cleanHtml(e.target.value) });
            }}
          />
          {removed.length > 0 && (
            <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
              {t("phishing.htmlRemoved", { tags: removed.join(", ") })}
            </p>
          )}
          <p className="text-xs text-ink-faint">{t("phishing.htmlHelp")}</p>
        </>
      )}
      {tab === "text" && (
        <>
          <Textarea
            aria-label={t("phishing.tab_text")}
            rows={14}
            readOnly={!ownText}
            className={ownText ? undefined : "bg-subtle text-ink-muted"}
            value={body}
            onChange={(e) => onChange({ body: e.target.value })}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={ownText}
              onChange={(e) => onChange({ ownText: e.target.checked, body })}
            />
            {t("phishing.ownText")}
          </label>
          <p className="text-xs text-ink-faint">
            {t(ownText ? "phishing.ownTextHelp" : "phishing.autoTextHelp")}
          </p>
        </>
      )}
    </div>
  );
}

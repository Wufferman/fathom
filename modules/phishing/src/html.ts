/**
 * The styled version of a training mail. HTML is read into a tree that holds only the tags, attributes and styles named
 * here, and everything shown or sent is written from that tree: no scripts, no fields to type in, nothing loaded from
 * elsewhere, and every link is the training link whatever it pointed to.
 */
import { paragraphs } from "./message.js";

export interface Element {
  tag: string;
  attrs: Record<string, string>;
  style: Record<string, string>;
  children: Node[];
}
export type Node = string | Element;

const BLOCKS = new Set(
  "p div h1 h2 h3 h4 ul ol li blockquote table thead tbody tfoot tr td th hr center".split(" "),
);
const ALLOWED = new Set([...BLOCKS, ..."a b strong i em u s small sub sup span br".split(" ")]);
/** What these hold is not for reading, or of no use without them. */
const SKIPPED = new Set(
  "script style head title template noscript iframe object svg math select textarea video audio canvas".split(
    " ",
  ),
);
const VOID = new Set("br hr img input meta link area base col embed source track wbr".split(" "));
const AS_DIV = new Set("body section article header footer main".split(" "));
/** Part of every document, or of what word processors write: not worth mentioning. */
const QUIET = new Set("html head title meta link font col colgroup label".split(" "));
const ATTRIBUTES = new Set(
  "align valign width height bgcolor border cellpadding cellspacing colspan rowspan".split(" "),
);
const STYLES =
  /^(color|background-color|font-(size|family|weight|style)|text-(align|decoration|transform)|line-height|letter-spacing|(padding|margin|border)(-(top|right|bottom|left))?|border-(radius|collapse|spacing)|(max-)?width|height|vertical-align)$/;
const FONT_SIZES = ["", "11px", "13px", "15px", "18px", "24px", "32px", "42px"];
const MAX_DEPTH = 60;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  euro: "€",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  aelig: "æ",
  oslash: "ø",
  aring: "å",
  AElig: "Æ",
  Oslash: "Ø",
  Aring: "Å",
};
const decode = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([A-Za-z]{2,8}));/g, (all, dec, hex, name) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name]! : all;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code)
      : "";
  });
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Colours, sizes and names; no functions but colours, so no addresses, and nothing negative that moves out of place. */
function styleValue(value: string): string | null {
  const v = value.replace(/\s*!important\s*$/i, "").trim();
  if (!v || v.length > 200 || !/^[\w\s#%.,()'"-]+$/.test(v)) return null;
  if (/\(/.test(v.replace(/\b(rgb|hsl)a?\([\d\s.,%]*\)/gi, "")) || /(^|[\s,(])-/.test(v)) return null;
  return v;
}

function styles(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of text.split(";")) {
    const i = rule.indexOf(":");
    if (i < 0) continue;
    let name = rule.slice(0, i).trim().toLowerCase();
    const value = styleValue(rule.slice(i + 1));
    if (name === "background") name = "background-color";
    if (name === "display") {
      if (value === "inline-block" || value === "block") out[name] = value;
    } else if (value && STYLES.test(name)) out[name] = value;
  }
  return out;
}

const OPEN = /<([A-Za-z][\w:-]*)/y;
const CLOSE = /<\/([A-Za-z][\w:-]*)[^>]*>/y;
/** Where the tag that starts before `at` ends: a ">" outside quotes, or simply the next one when a quote never closes. */
function tagEnd(html: string, at: number): number {
  const first = html.indexOf(">", at);
  for (let i = at; i < html.length; i++) {
    const c = html[i];
    if (c === ">") return i;
    if (c === '"' || c === "'") {
      i = html.indexOf(c, i + 1);
      if (i < 0) return first;
    }
  }
  return first;
}
const ATTRIBUTE = /([A-Za-z-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

/** Reads any HTML, however untidy. `removed` names the tags that were left out and that someone might miss. */
export function parseHtml(html: string): { nodes: Node[]; removed: string[] } {
  const root: Element = { tag: "", attrs: {}, style: {}, children: [] };
  const stack: Element[] = [root];
  const removed = new Set<string>();
  const top = () => stack.at(-1)!;
  const isBlock = (n: Node | undefined) => typeof n === "object" && BLOCKS.has(n.tag);

  const text = (raw: string) => {
    const t = decode(raw.replace(/[ \t\r\n\f]+/g, " "));
    if (!t) return;
    const { tag, children } = top();
    const last = children.at(-1);
    // Space between blocks is only there to make the source readable.
    if (t === " " && (last === undefined ? !tag || BLOCKS.has(tag) : isBlock(last))) return;
    if (typeof last === "string") children[children.length - 1] = last + t;
    else children.push(t);
  };
  /** Closes the nearest open element among `tags`, unless one of `within` is nearer. */
  const close = (tags: string[], within: string[]) => {
    for (let i = stack.length - 1; i > 0; i--) {
      if (tags.includes(stack[i]!.tag)) return void (stack.length = i);
      if (within.includes(stack[i]!.tag)) return;
    }
  };

  const lastEnd = html.lastIndexOf(">");
  for (let at = 0; at < html.length;) {
    const next = html.indexOf("<", at);
    if (next !== at) {
      text(html.slice(at, next < 0 ? undefined : next));
      if (next < 0) break;
      at = next;
    }
    if (/^<[!?]/.test(html.slice(at, at + 2))) {
      const comment = html.startsWith("<!--", at);
      const end = html.indexOf(comment ? "-->" : ">", at);
      if (end < 0) break;
      at = end + (comment ? 3 : 1);
      continue;
    }
    CLOSE.lastIndex = OPEN.lastIndex = at;
    const closing = at <= lastEnd ? CLOSE.exec(html) : null;
    if (closing) {
      at = CLOSE.lastIndex;
      const name = closing[1]!.toLowerCase();
      // A stray end inside a cell does not close what is around the table.
      const within =
        name === "table" ? [] : /^(td|th|tr|tbody|thead|tfoot)$/.test(name) ? ["table"] : ["td", "th"];
      close([AS_DIV.has(name) ? "div" : name === "font" ? "span" : name], within);
      continue;
    }
    const opening = OPEN.exec(html);
    if (!opening || at > lastEnd) {
      text("&lt;");
      at++;
      continue;
    }
    const end = tagEnd(html, OPEN.lastIndex);
    const inside = html.slice(OPEN.lastIndex, end);
    at = end + 1;
    let tag = opening[1]!.toLowerCase();
    if (SKIPPED.has(tag)) {
      if (!QUIET.has(tag)) removed.add(tag);
      const closer = new RegExp(`</${tag}[^>]*>`, "gi");
      closer.lastIndex = at;
      // Without an end, the rest belongs to it.
      if (!/\/\s*$/.test(inside)) at = closer.exec(html) ? closer.lastIndex : html.length;
      continue;
    }
    const attrs: Record<string, string> = {};
    let style: Record<string, string> = {};
    for (const m of inside.matchAll(ATTRIBUTE)) {
      const name = m[1]!.toLowerCase();
      const value = decode(m[2] ?? m[3] ?? m[4] ?? "").trim();
      if (name === "style") style = styles(value);
      else if (ATTRIBUTES.has(name) && /^[\w#%.]{1,30}$/.test(value)) attrs[name] = value;
      else if (tag === "font") {
        if (name === "color" && styleValue(value)) style.color = value;
        if (name === "face" && styleValue(value)) style["font-family"] = value;
        if (name === "size" && FONT_SIZES[Number(value)]) style["font-size"] = FONT_SIZES[Number(value)]!;
      }
    }
    if (AS_DIV.has(tag)) tag = "div";
    if (tag === "font") tag = "span";
    if (!ALLOWED.has(tag)) {
      if (!QUIET.has(tag) && !tag.includes(":")) removed.add(tag);
      continue;
    }
    // What people leave open.
    if (BLOCKS.has(tag)) close(["p"], ["td", "th", "li", "div", "blockquote"]);
    if (tag === "li") close(["li"], ["ul", "ol", "table"]);
    if (tag === "td" || tag === "th") close(["td", "th"], ["tr", "table"]);
    if (tag === "tr") close(["tr"], ["table"]);
    if (tag === "a") close(["a"], ["td", "th", "table"]);
    const element: Element = { tag, attrs, style, children: [] };
    top().children.push(element);
    if (!VOID.has(tag) && stack.length < MAX_DEPTH) stack.push(element);
  }
  return { nodes: root.children, removed: [...removed] };
}

/** The tree as HTML again, with every link going to `url`. */
export function writeHtml(nodes: Node[], url = "link"): string {
  return nodes
    .map((n) => {
      if (typeof n === "string") return escapeHtml(n);
      const style = Object.entries(n.style)
        .map(([k, v]) => `${k}:${v}`)
        .join(";");
      const attrs = { ...(n.tag === "a" ? { href: url } : {}), ...n.attrs, ...(style ? { style } : {}) };
      const open = `<${n.tag}${Object.entries(attrs)
        .map(([k, v]) => ` ${k}="${escapeHtml(v)}"`)
        .join("")}>`;
      const end = BLOCKS.has(n.tag) ? "\n" : "";
      return VOID.has(n.tag) ? open + end : `${open}${writeHtml(n.children, url)}</${n.tag}>${end}`;
    })
    .join("");
}

export const cleanHtml = (html: string) => writeHtml(parseHtml(html).nodes).trim();

/** Every text in the tree, in order: what a warning sign can point at. */
export const textsOf = (nodes: Node[]): string[] =>
  nodes.flatMap((n) => (typeof n === "string" ? [n] : textsOf(n.children)));
export const linksIn = (nodes: Node[]): boolean =>
  nodes.some((n) => typeof n === "object" && ((n.tag === "a" && !!plain(n.children)) || linksIn(n.children)));
const plain = (nodes: Node[]) =>
  textsOf(nodes)
    .join("")
    .replace(/[\s[\]]+/g, " ")
    .trim();

/** The plain-text version, for mail programs that show no styling; links become [words](link). */
export function textOf(nodes: Node[]): string {
  let out = "";
  let lines = 0;
  let bullet = "";
  const write = (t: string) => {
    let s = t.replace(/[\s\u00a0]+/g, " ");
    if (lines || !out || out.endsWith(" ")) s = s.trimStart();
    if (!s) return;
    if (lines && out) out = out.trimEnd() + "\n".repeat(lines);
    out += bullet + s;
    bullet = "";
    lines = 0;
  };
  const walk = (list: Node[], number: { n: number } | null) => {
    for (const n of list) {
      if (typeof n === "string") write(n);
      else if (n.tag === "br") lines = Math.min(2, lines + 1);
      else if (n.tag === "a") {
        const words = plain(n.children);
        if (words) write(`[${words}](link)`);
      } else if (n.tag === "td" || n.tag === "th") {
        write(" ");
        walk(n.children, null);
      } else {
        const gap = !BLOCKS.has(n.tag) ? 0 : n.tag === "div" || n.tag === "tr" || n.tag === "li" ? 1 : 2;
        lines = Math.max(lines, gap);
        if (n.tag === "li") bullet = number ? `${++number.n}. ` : "- ";
        walk(n.children, n.tag === "ol" ? { n: 0 } : null);
        lines = Math.max(lines, gap);
      }
    }
  };
  walk(nodes, null);
  return out.trim();
}

export const BASE_STYLE = "font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#222222";

export const LOOKS = ["simple", "notice"] as const;
export type Look = (typeof LOOKS)[number];
const words = (s: string) => escapeHtml(s).replace(/\n/g, "<br>");

/** Lays a plain text out: as an ordinary mail, or as a notice with a bar on top and the link as a button. */
export function layOut(text: string, look: Look): string {
  const body = paragraphs(text)
    .map((p) => {
      if (look === "notice" && p.length === 1 && p[0]!.link)
        // A cell, because Outlook ignores space around the words of a link.
        return `<table cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#1f5fa8" style="background-color:#1f5fa8;border-radius:4px;padding:10px 20px"><a href="link" style="color:#ffffff;font-weight:bold;text-decoration:none">${words(p[0]!.text)}</a></td></tr></table>`;
      return `<p>${p.map((x) => (x.link ? `<a href="link">${words(x.text)}</a>` : words(x.text))).join("")}</p>`;
    })
    .join("");
  return cleanHtml(
    look === "simple"
      ? body
      : `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;border:1px solid #d5d9df"><tr><td bgcolor="#1f5fa8" height="6" style="background-color:#1f5fa8"></td></tr><tr><td style="padding:12px 28px 20px 28px">${body}</td></tr></table>`,
  );
}

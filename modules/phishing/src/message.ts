import { BASE_STYLE, escapeHtml, layOut, parseHtml, writeHtml } from "./html.js";

/**
 * The text of a training mail. Paragraphs are separated by an empty line, [words](link) is the link, and {{name}},
 * {{first_name}} and {{company}} are filled in per person. A mail usually has a styled version as well (html.ts); the
 * text is then what mail programs without styling show. Shared by the server and the pages.
 */
export interface Sign {
  /** Words in the sender, the subject or the text that the sign is about; empty for the mail as a whole. */
  quote: string;
  /** Why they should make you stop. */
  why: string;
}

export interface MailText {
  fromName: string;
  subject: string;
  body: string;
  /** The styled version, cleaned by cleanHtml(). */
  html: string | null;
  signs: Sign[];
}

export interface Person {
  name: string;
  company: string;
}

export function fill(text: string, p: Person): string {
  const words: Record<string, string> = {
    name: p.name,
    first_name: p.name.split(/\s+/)[0] ?? "",
    company: p.company,
  };
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, key: string) =>
    Object.hasOwn(words, key) ? words[key]! : all,
  );
}

export function fillMail(m: MailText, p: Person): MailText {
  return {
    fromName: fill(m.fromName, p),
    subject: fill(m.subject, p),
    body: fill(m.body, p),
    html: m.html && fill(m.html, { name: escapeHtml(p.name), company: escapeHtml(p.company) }),
    signs: m.signs.map((s) => ({ quote: fill(s.quote, p), why: s.why })),
  };
}

export interface Piece {
  text: string;
  link: boolean;
}
const LINK = /\[([^\]\n]+)\]\(link\)/g;
export const hasLink = (body: string) => body.search(LINK) >= 0;

/** Paragraphs of pieces, some of which are the link. */
export function paragraphs(body: string): Piece[][] {
  return body
    .trim()
    .split(/\n\s*\n/)
    .map((p) => {
      const out: Piece[] = [];
      let at = 0;
      for (const m of p.matchAll(LINK)) {
        if (m.index > at) out.push({ text: p.slice(at, m.index), link: false });
        out.push({ text: m[1]!, link: true });
        at = m.index + m[0].length;
      }
      if (at < p.length) out.push({ text: p.slice(at), link: false });
      return out;
    });
}

export const toText = (body: string, url: string) =>
  paragraphs(body)
    .map((p) => p.map((x) => (x.link ? `${x.text}: ${url}` : x.text)).join(""))
    .join("\n\n");

/** The mail as it is sent, with its link: text for every mail program, and HTML for those that show it. */
export function compose(m: MailText, url: string): { subject: string; text: string; html: string } {
  const html = writeHtml(parseHtml(m.html ?? layOut(m.body, "simple")).nodes, url);
  return {
    subject: m.subject,
    text: toText(m.body, url),
    html: `<!doctype html><html><head><meta charset="utf-8"></head><body style="${BASE_STYLE}">${html}</body></html>`,
  };
}

/** Splits a text at the signs' quotes; `sign` is the sign's number, counted from 0. */
export function marked(text: string, signs: Sign[]): { text: string; sign: number | null }[] {
  let out: { text: string; sign: number | null }[] = [{ text, sign: null }];
  signs.forEach((s, n) => {
    if (!s.quote) return;
    out = out.flatMap((part) => {
      const i = part.sign === null ? part.text.indexOf(s.quote) : -1;
      if (i < 0) return [part];
      return [
        { text: part.text.slice(0, i), sign: null },
        { text: s.quote, sign: n },
        { text: part.text.slice(i + s.quote.length), sign: null },
      ].filter((x) => x.text);
    });
  });
  return out;
}

const DAY = 864e5;
/**
 * When to send: `count` moments spread at random over working hours (8 to 16, Monday to Friday, server time) of `days`
 * working days from `from`, so that colleagues do not all get the mail at once.
 */
export function moments(from: Date, days: number, count: number, random = Math.random): Date[] {
  const windows: [start: number, end: number][] = [];
  for (let d = new Date(from); windows.length < days; d = new Date(d.getTime() + DAY)) {
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    const at = (hour: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour).getTime();
    const start = Math.max(at(8), from.getTime());
    // Too late today to be worth calling a day.
    if (at(16) - start >= 30 * 60_000) windows.push([start, at(16)]);
  }
  const total = windows.reduce((n, [a, b]) => n + b - a, 0);
  return Array.from({ length: count }, () => {
    let t = random() * total;
    for (const [a, b] of windows) {
      if (t < b - a) return new Date(a + t);
      t -= b - a;
    }
    return new Date(windows.at(-1)![1]);
  }).sort((a, b) => a.getTime() - b.getTime());
}

import { describe, expect, it } from "vitest";
import { cleanHtml, layOut, linksIn, parseHtml, textOf } from "../src/html.js";
import { compose, fillMail } from "../src/message.js";
import { EXAMPLES } from "../src/examples.js";

const url = "https://isms.example.com/m/abc";
const text = (html: string) => textOf(parseHtml(html).nodes);

describe("styled mail", () => {
  it("keeps styling and drops everything that could do something", () => {
    for (const bad of [
      `<script>alert(1)</script>`,
      `<ScRiPt src=x>alert(1)`,
      `<img src=x onerror=alert(1)>`,
      `<svg><script>alert(1)</script></svg>`,
      `<p onclick="alert(1)">x</p>`,
      `<p onclick='alert(1)' style="color:red">x</p>`,
      `<a href="javascript:alert(1)">x</a>`,
      `<iframe src="https://evil.example"></iframe>`,
      `<form action="https://evil.example"><input type=password name=p><button>Go</button></form>`,
      `<p style="background:url(https://evil.example/x)">x</p>`,
      `<p style="background-color:u\\72l(https://evil.example)">x</p>`,
      `<p style="position:fixed;top:0;margin:-20px;color:expression(alert(1))">x</p>`,
      `<style>@import "https://evil.example"</style>`,
      `<<script>alert(1)</script>`,
      `<p title="</p><script>alert(1)</script>">x</p>`,
      `<math><mtext><script>alert(1)</script></mtext></math>`,
      `<p align="x&quot; onclick=&quot;alert(1)">x</p>`,
      `<!--><script>alert(1)</script>-->`,
    ]) {
      const out = cleanHtml(bad);
      expect(out, bad).not.toMatch(
        /<(script|img|svg|iframe|form|input|button|style|math)|\son\w+=|javascript|evil|url\(|expression|position|-20px/i,
      );
      expect(cleanHtml(out), bad).toBe(out);
    }
    expect(
      cleanHtml(`<P STYLE='Color: #F00; font-size:20px !important'><B>Hi</B> &aring;&nbsp;&lt;</P>`),
    ).toBe(`<p style="color:#F00;font-size:20px"><b>Hi</b> å\u00a0&#60;</p>`);
    expect(cleanHtml(`<font color="#ff0000" size="5">x</font>`)).toBe(
      `<span style="color:#ff0000;font-size:24px">x</span>`,
    );
  });

  it("says what it left out", () => {
    expect(
      parseHtml(`<html><head><title>x</title></head><body><img src=x><form>y</form></body></html>`).removed,
    ).toEqual(["img", "form"]);
  });

  it("reads untidy HTML, and does not take long over it", () => {
    expect(cleanHtml("<ul><li>a<li>b</ul><p>c<p>d")).toBe(
      "<ul><li>a</li>\n<li>b</li>\n</ul>\n<p>c</p>\n<p>d</p>",
    );
    expect(cleanHtml("<b>a</i></b></p> 1 < 2")).toBe("<b>a</b> 1 &#60; 2");
    expect(cleanHtml("<table><tr><td>a<td><p>b</table>c")).toContain("</table>\nc");
    // Milliseconds each; reading the rest again at every "<" would take many seconds.
    for (const x of [
      "<div>",
      "<p ",
      "<!--",
      "<a href='",
      "&",
      "<",
      "</b>",
      "[x](",
      "<script>",
      `<p '>`,
      `<p '><p ">`,
    ])
      for (const end of ["", ">", `'>`]) {
        const t = performance.now();
        textOf(parseHtml(cleanHtml(x.repeat(100_000 / x.length) + end)).nodes);
        expect(performance.now() - t, x + end).toBeLessThan(1000);
      }
  });

  it("writes the plain text from it", () => {
    expect(
      text(
        `<h1>Hello</h1><p>One<br>two <b>three</b></p><ul><li>a</li><li>b</li></ul><ol><li>c</li><li>d</li></ol><div>e</div><div><a href="https://x.example">Click <b>here</b></a> now</div>`,
      ),
    ).toBe("Hello\n\nOne\ntwo three\n\n- a\n- b\n\n1. c\n2. d\n\ne\n[Click here](link) now");
  });

  it("sends every link to the training page, with names filled in as text", () => {
    const html = cleanHtml(
      `<p style="color:red">Hi {{first_name}}</p><a href="https://elsewhere.example">Go</a>`,
    );
    const m = fillMail(
      { fromName: "x", subject: "s", body: "Hi {{first_name}}\n\n[Go](link)", html, signs: [] },
      { name: "<b>Kim</b>", company: "" },
    );
    const sent = compose(m, url);
    expect(sent.html).toContain(`<p style="color:red">Hi &#60;b&#62;Kim&#60;/b&#62;</p>`);
    expect(sent.html).toContain(`<a href="${url}">Go</a>`);
    expect(sent.html).not.toContain("elsewhere");
    expect(sent.text).toBe(`Hi <b>Kim</b>\n\nGo: ${url}`);
    expect(compose({ ...m, html: null }, url).html).toContain(`<a href="${url}">Go</a>`);
  });

  it("loses no words when a text is laid out and read back", () => {
    for (const x of [...EXAMPLES.en, ...EXAMPLES.da])
      for (const look of ["simple", "notice"] as const) {
        const nodes = parseHtml(layOut(x.body, look)).nodes;
        expect(linksIn(nodes)).toBe(true);
        expect(textOf(nodes)).toBe(x.body);
      }
  });
});

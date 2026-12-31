import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../src/examples.js";
import { fill, fillMail, hasLink, marked, moments, toHtml, toText } from "../src/message.js";

const person = { name: "Kim Jensen", company: "Demo ApS" };
const url = "https://isms.example.com/m/abc";

describe("the text of a training mail", () => {
  it("fills in the person and leaves other words alone", () => {
    expect(fill("Hi {{first_name}} ({{ name }}) at {{company}} {{toString}}", person)).toBe(
      "Hi Kim (Kim Jensen) at Demo ApS {{toString}}",
    );
  });

  it("writes the link as text and as HTML, with everything else escaped", () => {
    const body = "Hi <b>\n\n[Click & see](link) now";
    expect(toText(body, url)).toBe(`Hi <b>\n\nClick & see: ${url} now`);
    const html = toHtml(body, url + '"><script>');
    expect(html).toContain("Hi &#60;b&#62;");
    expect(html).toContain("Click &#38; see</a> now");
    expect(html).not.toMatch(/<script|<b>/);
    expect(toHtml("[x](https://evil.example)", url)).not.toContain("<a ");
  });

  it("marks each warning sign with its number", () => {
    const signs = [
      { quote: "two", why: "" },
      { quote: "", why: "" },
      { quote: "one", why: "" },
    ];
    expect(marked("one two three", signs)).toEqual([
      { text: "one", sign: 2 },
      { text: " ", sign: null },
      { text: "two", sign: 0 },
      { text: " three", sign: null },
    ]);
  });

  it("has the same examples in both languages, each with a link and signs that are in the mail", () => {
    expect(EXAMPLES.da.map((x) => x.id)).toEqual(EXAMPLES.en.map((x) => x.id));
    for (const x of [...EXAMPLES.en, ...EXAMPLES.da]) {
      expect(hasLink(x.body), x.id).toBe(true);
      const m = fillMail(x, person);
      for (const s of m.signs)
        expect(`${m.fromName}\n${m.subject}\n${m.body}`.includes(s.quote), `${x.id}: ${s.quote}`).toBe(true);
    }
  });
});

describe("when mails go out", () => {
  it("is in working hours, from now on, over the days asked for", () => {
    const friday = new Date(2026, 0, 2, 15, 0);
    const all = moments(friday, 2, 300);
    expect(all).toHaveLength(300);
    for (const d of all) {
      expect(d.getTime()).toBeGreaterThanOrEqual(friday.getTime());
      expect([1, 5]).toContain(d.getDay());
      expect(d.getHours()).toBeGreaterThanOrEqual(8);
      expect(d.getHours() * 60 + d.getMinutes()).toBeLessThanOrEqual(16 * 60);
    }
    expect(new Set(all.map((d) => d.getDay()))).toEqual(new Set([1, 5]));
  });
  it("skips a day that is nearly over", () => {
    expect(moments(new Date(2026, 0, 2, 15, 45), 1, 5).every((d) => d.getDay() === 1)).toBe(true);
  });
});

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { qrDataUrl, qrModules, readXlsx, writeXlsx, type Sheet } from "../src/index.js";
import { readZip, writeZip } from "../src/zip.js";

// What a browser has and Node has not.
globalThis.DOMParser = new JSDOM().window.DOMParser;

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, `file://${__dirname}/`))).buffer;
const texts = (s: Sheet) => s.rows.map((r) => r.map((c) => c.text));

describe("Excel files", () => {
  it("reads one written by LibreOffice", async () => {
    const [sheet] = await readXlsx(fixture("libreoffice.xlsx"));
    expect(sheet!.rows).toEqual([
      [
        { text: "py" },
        { text: "2026-01-02" },
        { text: "TRUE", formula: "TRUE()" },
        { text: "pyx", formula: 'A1&"x"' },
      ],
    ]);
  });

  it("reads rich text, links, errors, times and number formats with a d in them", async () => {
    const [sheet] = await readXlsx(fixture("other.xlsx"), { maxCols: 6 });
    expect(sheet!.name).toBe("Æ & <b>");
    expect(texts(sheet!)).toEqual([
      ["a", "  sp ", "l1\nl2", "1.5", "TRUE", "2026-02-03"],
      ["", "", "", "", "", ""],
      ["", "", "", "", "", ""],
      ["", "", "rich", "", "", ""],
      ["", "site", "", "", "", ""],
      ["", "", "", "", "#DIV/0!", ""],
      ["06:00", "5", "", "", "", ""],
    ]);
    expect((await readXlsx(fixture("other.xlsx"), { maxRows: 1, maxCols: 2 }))[0]!.rows).toHaveLength(1);
  });

  it("reads back what it writes, and never lets a text become a formula", async () => {
    const bytes = await writeXlsx(
      [
        {
          name: "S/oA:1's",
          headRow: 2,
          widths: [10, 20],
          rows: [
            { look: "title", cells: ['T — æ <&> "q" _x0041_\u0001 🔥'] },
            { look: "head", cells: ["Ref", "When"] },
            ["=1+1", new Date("2026-05-06")],
            [4.25, { formula: "SUM(1,2)", value: 3 }],
          ],
        },
        { name: "Two", rows: [["x"]] },
      ],
      { creator: "Fathom" },
    );
    const sheets = await readXlsx(bytes.buffer);
    expect(sheets.map((s) => s.name)).toEqual(["S oA 1's", "Two"]);
    expect(sheets[0]!.rows).toEqual([
      [{ text: 'T — æ <&> "q" _x0041_ 🔥' }, { text: "" }],
      [{ text: "Ref" }, { text: "When" }],
      [{ text: "=1+1" }, { text: "2026-05-06" }],
      [{ text: "4.25" }, { text: "3", formula: "SUM(1,2)" }],
    ]);
  });

  it("says so when a file is something else or damaged", async () => {
    await expect(readXlsx(new TextEncoder().encode("Ref,Text\n").buffer as ArrayBuffer)).rejects.toThrow(
      /not a readable zip/,
    );
    await expect(readXlsx((await writeZip({ "a.txt": "a" })).buffer)).rejects.toThrow(
      /not an Excel workbook/,
    );
    const cut = fixture("other.xlsx").slice(400);
    await expect(readXlsx(cut)).rejects.toThrow();
  });

  it("stops at a zip that unpacks to far more than it is", async () => {
    const bomb = await writeZip({ "a.xml": " ".repeat(5_000_000) });
    expect(bomb.length).toBeLessThan(10_000);
    await expect(readZip(bomb.buffer, 1_000_000).text("a.xml")).rejects.toThrow(/too large/);
  });
});

describe("QR codes", () => {
  // Compared with those of the qrcode package, for every size, before it was removed.
  const print = (m: boolean[][]) =>
    createHash("sha256")
      .update(m.map((r) => r.map(Number).join("")).join("\n"))
      .digest("hex")
      .slice(0, 16);

  const PRINTS: [number, "M" | "H", string][] = [
    [1, "M", "69f9264c2c9168ac"],
    [60, "M", "f5fffda341ea9371"],
    [180, "M", "2fb12a0c1528af7d"],
    [1000, "M", "5864bb4f7b347406"],
    [2300, "M", "982407065f904ff4"],
    [30, "H", "6522abf82e43721a"],
    [400, "H", "5770524464be8ca4"],
    [1270, "H", "1d0ae9ccfaee277b"],
  ];

  it("makes the code readers know, in the smallest size", () => {
    expect(qrModules("a").length).toBe(21);
    expect(
      PRINTS.map(([length, level]) => print(qrModules("Fathom!".repeat(400).slice(0, length), level))),
    ).toEqual(PRINTS.map((p) => p[2]));
    expect(() => qrModules("x".repeat(3000))).toThrow(/too long/);
  });

  it("is a picture without anything of the text in it", () => {
    const url = qrDataUrl('otpauth://totp/a?secret="><script>');
    expect(url).toMatch(/^data:image\/svg\+xml,/);
    expect(decodeURIComponent(url)).not.toContain("script");
  });
});

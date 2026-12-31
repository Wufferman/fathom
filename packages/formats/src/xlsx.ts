/**
 * Excel files (.xlsx): reads what the cells say, and writes simple tables. An .xlsx is a zip of XML files; this knows
 * the parts of them that hold values, not looks, charts or macros.
 */
import { readZip, writeZip } from "./zip.js";

export interface SheetCell {
  /** What the cell shows, more or less: dates as 2026-01-31, numbers unrounded. */
  text: string;
  /** Without the "=". Empty for a formula that is shared with, and only written in, another cell. */
  formula?: string;
}

export interface Sheet {
  name: string;
  /** Every row has the same number of cells. */
  rows: SheetCell[][];
}

const tags = (at: Document | Element, name: string) => Array.from(at.getElementsByTagNameNS("*", name));
/** Excel writes characters that XML cannot hold as _x000D_. */
const unescapeText = (s: string) =>
  s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
/** The text of a string: all its parts, without the reading aids (phonetic) of Japanese and Chinese. */
const richText = (at: Element) =>
  unescapeText(
    tags(at, "t")
      .filter((t) => t.parentElement?.localName !== "rPh")
      .map((t) => t.textContent)
      .join(""),
  );

/** "BC12" → row 11, column 54. */
function position(ref: string): { row: number; col: number } | null {
  const m = /^([A-Z]{1,3})(\d{1,7})$/.exec(ref);
  if (!m) return null;
  let col = 0;
  for (const c of m[1]!) col = col * 26 + c.charCodeAt(0) - 64;
  return { row: Number(m[2]) - 1, col: col - 1 };
}

/** The number formats Excel has built in that show a date or time. */
const isDateFormat = (id: number, custom: Map<number, string>) =>
  (id >= 14 && id <= 22) ||
  (id >= 27 && id <= 36) ||
  (id >= 45 && id <= 47) ||
  (id >= 50 && id <= 58) ||
  // y, m, d, h or s outside quoted text, escaped letters and [Red].
  /[ymdhs]/i.test((custom.get(id) ?? "").replace(/"[^"]*"|\\.|_.|\[(?![hms]+\])[^\]]*\]|General/gi, ""));

function dateText(serial: number, from1904: boolean): string {
  // Day 0 is 30 December 1899, which makes up for the 29 February 1900 Excel believes in.
  const at = new Date(
    Date.UTC(from1904 ? 1904 : 1899, from1904 ? 0 : 11, from1904 ? 1 : 30) + serial * 86_400_000,
  );
  if (Number.isNaN(at.getTime())) return String(serial);
  const iso = new Date(Math.round(at.getTime() / 1000) * 1000).toISOString();
  // Less than a day is a time of day.
  return serial >= 0 && serial < 1 ? iso.slice(11, 16) : iso.slice(0, 10);
}

/** Reads the sheets of a workbook, at most `maxRows` rows and `maxCols` columns of each. */
export async function readXlsx(
  file: ArrayBuffer,
  { maxRows = 100_000, maxCols = 100 }: { maxRows?: number; maxCols?: number } = {},
): Promise<Sheet[]> {
  const zip = readZip(file);
  const xml = async (name: string) => {
    const text = await zip.text(name);
    if (text === null) return null;
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error(`${name} in the workbook is damaged`);
    return doc;
  };
  const links = async (part: string) => {
    const slash = part.lastIndexOf("/") + 1;
    const doc = await xml(`${part.slice(0, slash)}_rels/${part.slice(slash)}.rels`);
    return (doc ? tags(doc, "Relationship") : []).map((r) => ({
      id: r.getAttribute("Id"),
      type: r.getAttribute("Type")?.split("/").pop(),
      part: new URL(r.getAttribute("Target") ?? "", `file:///${part}`).pathname.slice(1),
    }));
  };
  const main = (await links("")).find((l) => l.type === "officeDocument")?.part ?? "xl/workbook.xml";
  const book = await xml(main);
  if (!book) throw new Error("This is not an Excel workbook (.xlsx)");
  const parts = await links(main);
  const from1904 = /^(1|true)$/.test(tags(book, "workbookPr")[0]?.getAttribute("date1904") ?? "");

  const stringsDoc = await xml(parts.find((l) => l.type === "sharedStrings")?.part ?? "");
  const strings = stringsDoc ? tags(stringsDoc, "si").map(richText) : [];

  const styles = await xml(parts.find((l) => l.type === "styles")?.part ?? "");
  const custom = new Map(
    (styles ? tags(styles, "numFmt") : []).map((f) => [
      Number(f.getAttribute("numFmtId")),
      f.getAttribute("formatCode") ?? "",
    ]),
  );
  const formats = styles && tags(styles, "cellXfs")[0];
  const dates = (formats ? tags(formats, "xf") : []).map((f) =>
    isDateFormat(Number(f.getAttribute("numFmtId")), custom),
  );

  const read = (c: Element): SheetCell => {
    const f = tags(c, "f")[0];
    const v = tags(c, "v")[0]?.textContent ?? "";
    const type = c.getAttribute("t") ?? "n";
    let text = v;
    if (type === "s") text = strings[Number(v)] ?? "";
    else if (type === "inlineStr") text = richText(c);
    else if (type === "str") text = unescapeText(v);
    else if (type === "b") text = v === "1" ? "TRUE" : "FALSE";
    else if (type === "n" && v)
      text = dates[Number(c.getAttribute("s"))] ? dateText(Number(v), from1904) : String(Number(v));
    return f ? { text, formula: f.textContent ?? "" } : { text };
  };

  const sheets: Sheet[] = [];
  for (const s of tags(book, "sheet")) {
    const id = Array.from(s.attributes).find((a) => a.localName === "id" && a.name !== "id")?.value;
    const part = parts.find((l) => l.id === id);
    // Charts can have a sheet of their own; there are no cells in it.
    if (part?.type !== "worksheet") continue;
    const doc = await xml(part.part);
    if (!doc) continue;
    const rows: SheetCell[][] = [];
    let width = 0;
    let next = 0;
    for (const r of tags(doc, "row")) {
      const row = Number(r.getAttribute("r") ?? next + 1) - 1;
      next = row + 1;
      if (!(row >= 0) || row >= maxRows) continue;
      let col = 0;
      const cells: SheetCell[] = [];
      for (const c of tags(r, "c")) {
        col = position(c.getAttribute("r") ?? "")?.col ?? col;
        if (col < maxCols) {
          const cell = read(c);
          // Cells that only have a colour or border do not count.
          if (cell.text || cell.formula !== undefined) cells[col] = cell;
        }
        col++;
      }
      if (!cells.length) continue;
      rows[row] = cells;
      width = Math.max(width, cells.length);
    }
    sheets.push({
      name: s.getAttribute("name") ?? "",
      rows: Array.from(rows, (row) => Array.from({ length: width }, (_, i) => row?.[i] ?? { text: "" })),
    });
  }
  return sheets;
}

export type CellValue =
  string | number | Date | null | undefined | { formula: string; value: string | number };

/** How a row looks; the styles are made below, in this order. */
const LOOKS = ["plain", "date", "bold", "title", "note", "head"] as const;

export interface TableSheet {
  name: string;
  rows: (CellValue[] | { cells: CellValue[]; look: "bold" | "title" | "note" | "head" })[];
  /** Column widths, in characters. */
  widths?: number[];
  /** The number of the row (from 1) that names the columns: it stays in view and has filters. */
  headRow?: number;
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = "http://schemas.openxmlformats.org";
/* eslint-disable no-control-regex */
const NOT_IN_XML =
  /[\x00-\x08\x0b-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
/* eslint-enable no-control-regex */
const escape = (s: string) =>
  s
    // Text that looks like Excel's own escapes, then what XML cannot hold.
    .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, "_x005F_")
    .replace(NOT_IN_XML, "")
    .replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function column(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function cellXml(value: CellValue, ref: string, style: number): string {
  const s = style ? ` s="${style}"` : "";
  if (value === null || value === undefined || value === "") return style ? `<c r="${ref}"${s}/>` : "";
  if (value instanceof Date) {
    const serial = (value.getTime() - Date.UTC(1899, 11, 30)) / 86_400_000;
    return `<c r="${ref}" s="${style || LOOKS.indexOf("date")}"><v>${serial}</v></c>`;
  }
  if (typeof value === "object") {
    const type = typeof value.value === "string" ? ' t="str"' : "";
    return `<c r="${ref}"${s}${type}><f>${escape(value.formula)}</f><v>${escape(String(value.value))}</v></c>`;
  }
  if (typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}"${s}><v>${value}</v></c>`;
  // A text is written as one, so it is never run as a formula, whatever it starts with.
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escape(String(value).slice(0, 32_767))}</t></is></c>`;
}

function sheetXml(sheet: TableSheet): string {
  const rows = sheet.rows.map((r, i) => {
    const { cells, look } = Array.isArray(r) ? { cells: r, look: "plain" as const } : r;
    const xml = cells.map((v, c) => cellXml(v, `${column(c)}${i + 1}`, LOOKS.indexOf(look))).join("");
    return `<row r="${i + 1}">${xml}</row>`;
  });
  const head = sheet.headRow;
  const named = head ? sheet.rows[head - 1]! : [];
  const last = column((Array.isArray(named) ? named : named.cells).length - 1);
  const view = head
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${head}" topLeftCell="A${head + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : "";
  const cols = sheet.widths
    ? `<cols>${sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
    : "";
  const filter = head ? `<autoFilter ref="A${head}:${last}${Math.max(head, sheet.rows.length)}"/>` : "";
  return `${HEAD}<worksheet xmlns="${NS}/spreadsheetml/2006/main">${view}${cols}<sheetData>${rows.join("")}</sheetData>${filter}</worksheet>`;
}

const FONT = '<name val="Calibri"/><family val="2"/>';
const STYLES = `${HEAD}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="4"><font><sz val="11"/>${FONT}</font><font><b/><sz val="11"/>${FONT}</font><font><b/><sz val="14"/>${FONT}</font><font><i/><sz val="8"/>${FONT}</font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6F2F1"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6">${[
  'numFmtId="0" fontId="0" fillId="0"',
  'numFmtId="164" fontId="0" fillId="0" applyNumberFormat="1"',
  'numFmtId="0" fontId="1" fillId="0" applyFont="1"',
  'numFmtId="0" fontId="2" fillId="0" applyFont="1"',
  'numFmtId="0" fontId="3" fillId="0" applyFont="1"',
  'numFmtId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"',
]
  .map((x) => `<xf ${x} borderId="0" xfId="0"/>`)
  .join(
    "",
  )}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

/** Writes a workbook. `creator` is shown as its author. */
export async function writeXlsx(
  sheets: TableSheet[],
  { creator = "" }: { creator?: string } = {},
): Promise<Uint8Array<ArrayBuffer>> {
  // Excel allows 31 characters, without these.
  const names = sheets.map((s) => escape(s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31)));
  const type = (part: string, kind: string) =>
    `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-${kind}+xml"/>`;
  const link = (id: number, kind: string, target: string) =>
    `<Relationship Id="rId${id}" Type="${NS}/officeDocument/2006/relationships/${kind}" Target="${target}"/>`;
  const filters = sheets
    .map((s, i) => {
      if (!s.headRow) return "";
      const ref = /<autoFilter ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/.exec(sheetXml(s))!;
      return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${names[i]!.replace(/'/g, "''")}'!$${ref[1]}$${ref[2]}:$${ref[3]}$${ref[4]}</definedName>`;
    })
    .join("");
  return writeZip({
    "[Content_Types].xml": `${HEAD}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type("/xl/workbook.xml", "officedocument.spreadsheetml.sheet.main")}${type("/xl/styles.xml", "officedocument.spreadsheetml.styles")}${type("/docProps/core.xml", "package.core-properties")}${sheets.map((_, i) => type(`/xl/worksheets/sheet${i + 1}.xml`, "officedocument.spreadsheetml.worksheet")).join("")}</Types>`,
    "_rels/.rels": `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships">${link(1, "officeDocument", "xl/workbook.xml")}<Relationship Id="rId2" Type="${NS}/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    "docProps/core.xml": `${HEAD}<cp:coreProperties xmlns:cp="${NS}/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>${escape(creator)}</dc:creator></cp:coreProperties>`,
    "xl/workbook.xml": `${HEAD}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${filters ? `<definedNames>${filters}</definedNames>` : ""}</workbook>`,
    "xl/_rels/workbook.xml.rels": `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships">${sheets.map((_, i) => link(i + 1, "worksheet", `worksheets/sheet${i + 1}.xml`)).join("")}${link(sheets.length + 1, "styles", "styles.xml")}</Relationships>`,
    "xl/styles.xml": STYLES,
    ...Object.fromEntries(sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)])),
  });
}

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

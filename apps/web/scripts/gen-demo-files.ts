/**
 * Generates the fictional QMS documents served by the DemoConnector in the GitHub Pages demo.
 * All content is invented for "Demo Audiometrics ApS". Output: public/demo-files/ (git-ignored).
 */
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import ExcelJS from "exceljs";
import { PNG } from "pngjs";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "demo-files");
mkdirSync(OUT, { recursive: true });
/** Write via a temp file + rename so concurrent builds never read a half-written file. */
function writeAtomic(path: string, data: Uint8Array | string) {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}
const ORG = "Demo Audiometrics ApS";

async function pdf(file: string, title: string, version: string, sections: [string, string[]][]) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor(ORG);
  doc.setCreationDate(new Date("2026-01-01T00:00:00Z"));
  doc.setModificationDate(new Date("2026-01-01T00:00:00Z"));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([595, 842]);
  let y = 790;
  const line = (text: string, f = font, size = 11, color = rgb(0.1, 0.1, 0.1)) => {
    if (y < 60) {
      page = doc.addPage([595, 842]);
      y = 790;
    }
    page.drawText(text, { x: 56, y, size, font: f, color });
    y -= size + 7;
  };
  page.drawRectangle({ x: 0, y: 812, width: 595, height: 30, color: rgb(0.06, 0.46, 0.43) });
  page.drawText(`${ORG} — controlled document`, { x: 56, y: 822, size: 10, font: bold, color: rgb(1, 1, 1) });
  line(title, bold, 20);
  line(`Version ${version} · Fictional demo content`, font, 9, rgb(0.4, 0.4, 0.4));
  y -= 10;
  for (const [h, paras] of sections) {
    line(h, bold, 13);
    for (const p of paras) {
      // naive wrapping at ~90 characters
      const words = p.split(" ");
      let cur = "";
      for (const w of words) {
        if ((cur + " " + w).length > 90) {
          line(cur);
          cur = w;
        } else cur = cur ? `${cur} ${w}` : w;
      }
      if (cur) line(cur);
      y -= 4;
    }
    y -= 6;
  }
  writeAtomic(join(OUT, file), await doc.save({ useObjectStreams: false }));
}

async function docx(file: string, title: string, version: string, steps: string[], table?: string[][]) {
  const children: (Paragraph | Table)[] = [
    new Paragraph({ text: title, heading: HeadingLevel.TITLE }),
    new Paragraph({
      children: [
        new TextRun({
          text: `${ORG} · Version ${version} · Fictional demo content`,
          italics: true,
          color: "666666",
        }),
      ],
    }),
    new Paragraph({ text: "Purpose", heading: HeadingLevel.HEADING_1 }),
    new Paragraph(
      `This procedure describes how ${ORG} handles the activity named in the title. It is example content for the Fathom demo.`,
    ),
    new Paragraph({ text: "Procedure", heading: HeadingLevel.HEADING_1 }),
    ...steps.map((s, i) => new Paragraph({ text: `${i + 1}. ${s}` })),
  ];
  if (table) {
    children.push(new Paragraph({ text: "Responsibilities", heading: HeadingLevel.HEADING_1 }));
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: table.map(
          (r, i) =>
            new TableRow({
              children: r.map(
                (c) =>
                  new TableCell({
                    children: [new Paragraph({ children: [new TextRun({ text: c, bold: i === 0 })] })],
                  }),
              ),
            }),
        ),
      }),
    );
  }
  const d = new Document({ creator: ORG, title, sections: [{ children }] });
  writeAtomic(join(OUT, file), await Packer.toBuffer(d));
}

async function xlsx(file: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = ORG;
  wb.created = new Date("2026-01-05T00:00:00Z");
  const ws = wb.addWorksheet("Training matrix");
  ws.addRow(["Employee", "Role", "ISMS awareness", "Phishing simulation", "Secure development", "Due"]).font =
    { bold: true };
  const people = [
    ["Mette Holm", "CEO"],
    ["Anders Kjær", "ISMS manager"],
    ["Sofie Lund", "Developer"],
    ["Jonas Berg", "Developer"],
    ["Ida Nørgaard", "QA/RA"],
    ["Lars Friis", "IT"],
    ["Emma Dahl", "Support"],
  ];
  people.forEach(([n, r], i) =>
    ws.addRow([
      n,
      r,
      "✓",
      i % 3 === 0 ? "pending" : "✓",
      r === "Developer" ? "✓" : "n/a",
      new Date(Date.UTC(2026, 2 + i, 1)),
    ]),
  );
  ws.addRow([]);
  ws.addRow(["Completion", "", { formula: 'COUNTIF(C2:C8,"✓")/7' }, { formula: 'COUNTIF(D2:D8,"✓")/7' }]);
  ws.getColumn(1).width = 18;
  ws.getColumn(2).width = 16;
  [3, 4, 5].forEach((c) => (ws.getColumn(c).width = 20));
  ws.getColumn(6).width = 12;
  ws.getColumn(6).numFmt = "yyyy-mm-dd";
  const ws2 = wb.addWorksheet("Courses");
  ws2.addRow(["Course", "Frequency", "Owner"]).font = { bold: true };
  ws2.addRow(["ISMS awareness", "Yearly", "ISMS manager"]);
  ws2.addRow(["Phishing simulation", "Quarterly", "IT"]);
  ws2.addRow(["Secure development (IEC 81001-5-1)", "Yearly", "R&D lead"]);
  writeAtomic(join(OUT, file), new Uint8Array(await wb.xlsx.writeBuffer()));
}

function png(file: string) {
  const w = 640,
    h = 360;
  const img = new PNG({ width: w, height: h });
  const set = (x: number, y: number, [r, g, b]: number[]) => {
    const i = (w * y + x) << 2;
    img.data[i] = r!;
    img.data[i + 1] = g!;
    img.data[i + 2] = b!;
    img.data[i + 3] = 255;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, [248, 250, 250]);
  const box = (x0: number, y0: number, bw: number, bh: number, c: number[]) => {
    for (let y = y0; y < y0 + bh; y++)
      for (let x = x0; x < x0 + bw; x++)
        set(x, y, y - y0 < 3 || y0 + bh - y <= 3 || x - x0 < 3 || x0 + bw - x <= 3 ? [40, 40, 40] : c);
  };
  const lineH = (x0: number, x1: number, y: number) => {
    for (let x = x0; x <= x1; x++) {
      set(x, y, [60, 60, 60]);
      set(x, y + 1, [60, 60, 60]);
    }
  };
  const lineV = (x: number, y0: number, y1: number) => {
    for (let y = y0; y <= y1; y++) {
      set(x, y, [60, 60, 60]);
      set(x + 1, y, [60, 60, 60]);
    }
  };
  box(270, 20, 100, 50, [255, 214, 165]); // internet / firewall
  lineV(319, 70, 120);
  box(250, 120, 140, 50, [180, 220, 215]); // core switch
  lineH(110, 530, 200);
  lineV(319, 170, 200);
  [
    [60, "office"],
    [230, "servers"],
    [400, "lab"],
  ].forEach(([x]) => {
    lineV((x as number) + 50, 200, 240);
    box(x as number, 240, 100, 60, [200, 215, 245]);
  });
  box(500, 240, 100, 60, [230, 200, 230]);
  lineV(549, 200, 240);
  writeAtomic(join(OUT, file), PNG.sync.write(img));
}

const qmV1: [string, string[]][] = [
  [
    "1 Scope",
    [
      `${ORG} designs and services software for hearing diagnostics. This manual covers the quality management system for all products and sites.`,
    ],
  ],
  [
    "2 Process map",
    ["Management, core (design, production, service) and support processes are described in linked SOPs."],
  ],
  [
    "3 Document control",
    [
      "Controlled documents are kept in the document management system with versioning and approval workflow.",
    ],
  ],
];
await pdf("quality-manual-v1.pdf", "QM-001 Quality Manual", "1", qmV1);
await pdf("quality-manual-v2.pdf", "QM-001 Quality Manual", "2", [
  ...qmV1,
  [
    "4 Interfaces with the ISMS",
    [
      "Information security is managed in the ISMS. Shared processes: document control, internal audit, CAPA and management review.",
    ],
  ],
]);
await pdf("sop-internal-audit-v1.pdf", "SOP-015 Internal Audit", "1", [
  ["Purpose", ["Plan and perform internal audits of the integrated QMS and ISMS."]],
  [
    "Programme",
    [
      "A three-year programme covers all processes and Annex A themes; frequency depends on risk and previous results.",
    ],
  ],
  [
    "Reporting",
    [
      "Findings are classified as major, minor, observation or opportunity and handled through the CAPA process.",
    ],
  ],
]);
await pdf("management-review-2026.pdf", "REC Management Review Minutes 2026", "1", [
  ["Attendees", ["CEO, ISMS manager, QA/RA, R&D lead."]],
  [
    "Inputs",
    [
      "Status of previous actions, changes in context, nonconformities, monitoring results, audit results, risk status and improvement opportunities.",
    ],
  ],
  [
    "Decisions",
    [
      "Approve risk treatment plan 2026. Fund penetration test of the cloud service. Raise secure-development controls to Assure depth.",
    ],
  ],
]);
await docx(
  "sop-document-control-v3.docx",
  "SOP-004 Document Control",
  "3",
  [
    "Draft the document using the approved template.",
    "Request review from the process owner and QA/RA.",
    "Approve in the DMS; the system assigns the next version.",
    "Announce released documents and archive superseded versions.",
  ],
  [
    ["Role", "Responsibility"],
    ["Author", "Drafts and updates"],
    ["Process owner", "Reviews content"],
    ["QA/RA", "Approves and releases"],
  ],
);
await docx("sop-capa-v1.docx", "SOP-011 Corrective and Preventive Action", "1", [
  "Record the nonconformity with source and severity.",
  "Contain the problem and assess impact on products and information security.",
  "Find the root cause (5 whys or fishbone).",
  "Plan and implement corrective actions.",
  "Verify effectiveness after an agreed period.",
]);
await xlsx("training-matrix-v1.xlsx");
png("network-diagram-v1.png");
console.log(`demo files written to ${OUT}`);

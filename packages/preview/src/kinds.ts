export type PreviewKind = "pdf" | "docx" | "sheet" | "csv" | "image" | "text" | "office-other" | "unknown";

export function previewKind(mimeType: string, fileName = ""): PreviewKind {
  const m = mimeType.toLowerCase();
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (m === "application/pdf" || ext === "pdf") return "pdf";
  if (m.includes("wordprocessingml") || ext === "docx") return "docx";
  if (m.includes("spreadsheetml") || ext === "xlsx") return "sheet";
  if (m === "text/csv" || ext === "csv") return "csv";
  if (m.startsWith("image/") && !m.includes("heic") && !m.includes("svg")) return "image";
  if (m.startsWith("text/") || ext === "txt" || ext === "md") return "text";
  if (
    /msword|ms-excel|ms-powerpoint|presentationml|opendocument/.test(m) ||
    ["doc", "xls", "ppt", "pptx", "odt", "ods", "odp"].includes(ext)
  )
    return "office-other";
  return "unknown";
}

/** Minimal RFC 4180 CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string, max = 2000): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const delim =
    text.split("\n", 1)[0]!.split(";").length > text.split("\n", 1)[0]!.split(",").length ? ";" : ",";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      if (rows.length >= max) return rows;
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

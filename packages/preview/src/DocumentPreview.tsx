import { useEffect, useRef, useState } from "react";
import { buildSandboxedDocument } from "./sandbox.js";
import { parseCsv, previewKind } from "./kinds.js";

export interface PreviewSource {
  blob: Blob;
  mimeType: string;
  fileName: string;
}

export interface DocumentPreviewProps {
  load: () => Promise<PreviewSource>;
  /** Optional server-side PDF rendition (Gotenberg via gateway) for PPTX/DOC/XLS. */
  loadPdfRendition?: () => Promise<PreviewSource>;
  height?: number | string;
  labels?: Partial<
    Record<"loading" | "download" | "unsupported" | "formulasNote" | "failed" | "zoomIn" | "zoomOut", string>
  >;
}

const L = {
  loading: "Loading preview…",
  download: "Download",
  unsupported: "No inline preview for this format.",
  formulasNote: "Read-only view. Formulas are shown, never executed.",
  failed: "Preview failed",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
};

export function DocumentPreview({ load, loadPdfRendition, height = 640, labels }: DocumentPreviewProps) {
  const l = { ...L, ...labels };
  const [src, setSrc] = useState<PreviewSource | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setSrc(null);
    setErr(null);
    load()
      .then((s) => alive && setSrc(s))
      .catch((e: Error) => alive && setErr(e.message));
    return () => {
      alive = false;
    };
  }, [load]);
  if (err)
    return (
      <div role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
        {l.failed}: {err}
      </div>
    );
  if (!src)
    return (
      <div role="status" className="p-4 text-sm text-ink-muted">
        {l.loading}
      </div>
    );
  const kind = previewKind(src.mimeType, src.fileName);
  const download = <DownloadLink src={src} label={l.download} />;
  return (
    <div className="space-y-2" data-preview-kind={kind}>
      <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="truncate">{src.fileName}</span>
        {download}
      </div>
      <div className="overflow-hidden rounded-md border border-line bg-subtle" style={{ height }}>
        {kind === "pdf" && <PdfView blob={src.blob} labels={l} />}
        {kind === "docx" && <DocxView blob={src.blob} />}
        {kind === "sheet" && <SheetView blob={src.blob} note={l.formulasNote} />}
        {kind === "csv" && <CsvView blob={src.blob} />}
        {kind === "image" && <ImageView blob={src.blob} labels={l} />}
        {kind === "text" && <TextView blob={src.blob} />}
        {(kind === "office-other" || kind === "unknown") &&
          (loadPdfRendition && kind === "office-other" ? (
            <DocumentPreview load={loadPdfRendition} height="100%" labels={labels} />
          ) : (
            <div className="p-6 text-sm text-ink-muted">
              {l.unsupported} {download}
            </div>
          ))}
      </div>
    </div>
  );
}

function DownloadLink({ src, label }: { src: PreviewSource; label: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const u = URL.createObjectURL(src.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [src]);
  return (
    <a href={url} download={src.fileName} className="text-accent-700 hover:underline dark:text-accent-300">
      ⬇ {label}
    </a>
  );
}

function PdfView({ blob, labels }: { blob: Blob; labels: typeof L }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1.2);
  const [pages, setPages] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const host = ref.current!;
    host.innerHTML = "";
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
      pdfjs.GlobalWorkerOptions.workerSrc = worker;
      const doc = await pdfjs.getDocument({
        data: new Uint8Array(await blob.arrayBuffer()),
        enableXfa: false,
      }).promise;
      if (cancelled) return;
      setPages(doc.numPages);
      for (let i = 1; i <= Math.min(doc.numPages, 50); i++) {
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale: scale * (window.devicePixelRatio || 1) });
        const canvas = document.createElement("canvas");
        canvas.width = vp.width;
        canvas.height = vp.height;
        canvas.style.width = `${vp.width / (window.devicePixelRatio || 1)}px`;
        canvas.className = "mx-auto mb-3 block bg-white shadow";
        canvas.setAttribute("aria-label", `Page ${i}`);
        host.appendChild(canvas);
        await page.render({ canvas, viewport: vp }).promise;
        if (cancelled) return;
      }
    })().catch((e: Error) => {
      host.textContent = `PDF error: ${e.message}`;
    });
    return () => {
      cancelled = true;
    };
  }, [blob, scale]);
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line bg-surface px-2 py-1 text-xs">
        <button
          aria-label={labels.zoomOut}
          onClick={() => setScale((s) => Math.max(0.5, s - 0.2))}
          className="rounded px-2 hover:bg-subtle"
        >
          −
        </button>
        <span className="tabular-nums">{Math.round(scale * 100)}%</span>
        <button
          aria-label={labels.zoomIn}
          onClick={() => setScale((s) => Math.min(3, s + 0.2))}
          className="rounded px-2 hover:bg-subtle"
        >
          +
        </button>
        <span className="text-ink-muted">{pages ? `${pages} p.` : ""}</span>
      </div>
      <div ref={ref} className="flex-1 overflow-auto p-3" data-testid="pdf-pages" />
    </div>
  );
}

function DocxView({ blob }: { blob: Blob }) {
  const [doc, setDoc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const { renderAsync } = await import("docx-preview");
      // Render into a detached container, then serialise into a sandboxed iframe.
      const body = document.createElement("div");
      const styles = document.createElement("div");
      await renderAsync(blob, body, styles, {
        inWrapper: true,
        ignoreLastRenderedPageBreak: true,
        useBase64URL: true,
        renderComments: false,
        experimental: false,
      });
      if (alive) setDoc(buildSandboxedDocument(styles.innerHTML + body.innerHTML));
    })().catch(
      (e: Error) =>
        alive &&
        setDoc(
          buildSandboxedDocument(
            `<p style="padding:1rem">DOCX error: ${e.message.replace(/</g, "&lt;")}</p>`,
          ),
        ),
    );
    return () => {
      alive = false;
    };
  }, [blob]);
  if (!doc) return <div className="p-4 text-sm">…</div>;
  return (
    <iframe
      title="Document preview"
      sandbox=""
      srcDoc={doc}
      className="h-full w-full border-0 bg-white"
      data-testid="docx-frame"
    />
  );
}

interface SheetData {
  name: string;
  rows: { v: string; f?: string }[][];
}

function SheetView({ blob, note }: { blob: Blob; note: string }) {
  const [sheets, setSheets] = useState<SheetData[] | null>(null);
  const [active, setActive] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await blob.arrayBuffer());
      const out: SheetData[] = [];
      wb.eachSheet((ws) => {
        const rows: SheetData["rows"] = [];
        const maxCol = Math.min(ws.columnCount, 50);
        ws.eachRow({ includeEmpty: true }, (row, n) => {
          if (n > 1000) return;
          const cells: { v: string; f?: string }[] = [];
          for (let c = 1; c <= maxCol; c++) {
            const cell = row.getCell(c);
            const val = cell.value as unknown;
            if (val && typeof val === "object" && "formula" in (val as object)) {
              const fv = val as { formula: string; result?: unknown };
              cells.push({
                v:
                  fv.result === undefined || fv.result === null
                    ? ""
                    : String(typeof fv.result === "object" ? JSON.stringify(fv.result) : fv.result),
                f: `=${fv.formula}`,
              });
            } else if (val instanceof Date) cells.push({ v: val.toISOString().slice(0, 10) });
            else if (val && typeof val === "object" && "richText" in (val as object))
              cells.push({
                v: (val as { richText: { text: string }[] }).richText.map((r) => r.text).join(""),
              });
            else if (val && typeof val === "object" && "text" in (val as object))
              cells.push({ v: String((val as { text: string }).text) });
            else cells.push({ v: val === null || val === undefined ? "" : String(val) });
          }
          rows.push(cells);
        });
        out.push({ name: ws.name, rows });
      });
      setSheets(out);
    })().catch((e: Error) => setErr(e.message));
  }, [blob]);
  if (err) return <div className="p-4 text-sm text-red-700">XLSX error: {err}</div>;
  if (!sheets) return <div className="p-4 text-sm">…</div>;
  const s = sheets[active];
  return (
    <div className="flex h-full flex-col bg-surface">
      <p className="border-b border-line px-2 py-1 text-xs text-ink-muted">{note}</p>
      <div className="flex-1 overflow-auto">
        <table className="border-collapse text-xs" data-testid="sheet-grid">
          <tbody>
            {s?.rows.map((r, i) => (
              <tr key={i}>
                <th className="sticky left-0 border border-line bg-subtle px-1 text-ink-faint">{i + 1}</th>
                {r.map((c, j) => (
                  <td key={j} title={c.f} className="max-w-64 truncate border border-line px-1.5 py-0.5">
                    {c.v}
                    {c.f && <span className="ml-1 text-[9px] text-violet-600">ƒ</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div role="tablist" className="flex gap-1 border-t border-line px-2 py-1">
        {sheets.map((sh, i) => (
          <button
            key={sh.name}
            role="tab"
            aria-selected={i === active}
            onClick={() => setActive(i)}
            className={`rounded px-2 py-0.5 text-xs ${i === active ? "bg-accent-600 text-white" : "hover:bg-subtle"}`}
          >
            {sh.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function CsvView({ blob }: { blob: Blob }) {
  const [rows, setRows] = useState<string[][]>([]);
  useEffect(() => {
    void blob.text().then((t) => setRows(parseCsv(t)));
  }, [blob]);
  return (
    <div className="h-full overflow-auto bg-surface">
      <table className="border-collapse text-xs" data-testid="sheet-grid">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className="border border-line px-1.5 py-0.5">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ImageView({ blob, labels }: { blob: Blob; labels: typeof L }) {
  const [url, setUrl] = useState<string>();
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line bg-surface px-2 py-1 text-xs">
        <button
          aria-label={labels.zoomOut}
          onClick={() => setZoom((z) => Math.max(0.25, z / 1.25))}
          className="rounded px-2 hover:bg-subtle"
        >
          −
        </button>
        <span className="tabular-nums">{Math.round(zoom * 100)}%</span>
        <button
          aria-label={labels.zoomIn}
          onClick={() => setZoom((z) => Math.min(8, z * 1.25))}
          className="rounded px-2 hover:bg-subtle"
        >
          +
        </button>
      </div>
      <div className="flex-1 overflow-auto p-3">
        {url && (
          <img
            src={url}
            alt=""
            style={{ width: `${zoom * 100}%`, maxWidth: "none" }}
            className="mx-auto block"
          />
        )}
      </div>
    </div>
  );
}

function TextView({ blob }: { blob: Blob }) {
  const [t, setT] = useState("");
  useEffect(() => {
    void blob.text().then((x) => setT(x.slice(0, 200_000)));
  }, [blob]);
  return <pre className="h-full overflow-auto whitespace-pre-wrap bg-surface p-3 text-xs">{t}</pre>;
}

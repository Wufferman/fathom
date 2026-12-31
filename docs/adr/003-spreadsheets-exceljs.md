# ADR-003: exceljs instead of SheetJS

Status: accepted (2026-12)

SheetJS's current releases are distributed from its own CDN rather than the npm registry, which the build environment
cannot reach, and the npm-published version is outdated with known advisories. We use **exceljs** (MIT) for XLSX
export (SoA, reports) and for read-only XLSX preview and user-text import. Formulas are never evaluated in previews;
cached values are shown.

## Update (2026-12): our own reader and writer

exceljs brought 80-odd packages into the browser, one of them without a licence. We need little of it: the values in
the cells, and tables with a heading. `packages/formats` now does that in some 400 lines with what browsers have
built in (`DecompressionStream`, `DOMParser`). It was compared with exceljs, openpyxl and LibreOffice in both
directions. It knows no looks, charts or macros, and still never evaluates a formula. A file that unpacks to more than
256 MB is refused.

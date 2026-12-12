# ADR-003: exceljs instead of SheetJS

Status: accepted (2026-12)

SheetJS's current releases are distributed from its own CDN rather than the npm registry, which the build environment
cannot reach, and the npm-published version is outdated with known advisories. We use **exceljs** (MIT) for XLSX
export (SoA, reports) and for read-only XLSX preview and user-text import. Formulas are never evaluated in previews;
cached values are shown.

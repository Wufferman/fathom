import DOMPurify from "dompurify";

/**
 * Untrusted rendered HTML (e.g. docx-preview output) is sanitised AND shown in an iframe with
 * sandbox="" (no scripts, no same-origin, no forms, no top navigation) and a strict CSP.
 * Two independent layers: even if sanitising missed something, the sandbox blocks execution.
 */
export const SANDBOX_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";

export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    WHOLE_DOCUMENT: false,
    ADD_TAGS: ["style"],
    FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "input", "button", "link", "meta", "base"],
    FORBID_ATTR: ["srcdoc", "action", "formaction"],
    ALLOW_DATA_ATTR: false,
  });
}

export function buildSandboxedDocument(bodyHtml: string, extraCss = ""): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}"><style>body{margin:0;background:#e5e7eb;font-family:system-ui,sans-serif}.docx-wrapper{padding:16px!important;background:#e5e7eb!important}${extraCss}</style></head><body>${sanitizeHtml(bodyHtml)}</body></html>`;
}

/** Attributes for the preview iframe. Never add allow-scripts or allow-same-origin. */
export const SANDBOX_ATTR = "";

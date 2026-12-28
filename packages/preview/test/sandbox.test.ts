// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { buildSandboxedDocument, sanitizeHtml, SANDBOX_ATTR, SANDBOX_CSP } from "../src/sandbox.js";
import { parseCsv, previewKind } from "../src/kinds.js";

describe("preview sandbox", () => {
  it("removes scripts, handlers and active content from rendered DOCX HTML", () => {
    const evil = `<p onclick="alert(1)">x</p><script>alert(1)</script><img src=x onerror="alert(2)"><a href="javascript:alert(3)">l</a><iframe src="https://evil"></iframe><form action="https://evil"><input></form><style>p{color:red}</style>`;
    const out = sanitizeHtml(evil);
    expect(out).not.toMatch(/<script|onerror|onclick|javascript:|<iframe|<form|<input/i);
    expect(out).toContain("<style>");
  });
  it("wraps output with a strict CSP and the iframe sandbox grants nothing", () => {
    const doc = buildSandboxedDocument("<p>ok</p>");
    expect(doc).toContain(`content="${SANDBOX_CSP}"`);
    expect(SANDBOX_CSP).toContain("default-src 'none'");
    expect(SANDBOX_CSP).not.toMatch(/script-src/);
    expect(SANDBOX_ATTR).toBe("");
  });
});

describe("preview kinds", () => {
  it("detects formats", () => {
    expect(previewKind("application/pdf")).toBe("pdf");
    expect(previewKind("application/octet-stream", "a.DOCX")).toBe("docx");
    expect(previewKind("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe("sheet");
    expect(previewKind("application/vnd.openxmlformats-officedocument.presentationml.presentation")).toBe(
      "office-other",
    );
    expect(previewKind("image/svg+xml")).toBe("unknown");
  });
  it("parses CSV with quotes", () => {
    expect(parseCsv('a,"b,c","d""e"\r\n1,2,3')).toEqual([
      ["a", "b,c", 'd"e'],
      ["1", "2", "3"],
    ]);
  });
});

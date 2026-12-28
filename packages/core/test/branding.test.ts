import { describe, expect, it } from "vitest";
import { accentPalette, brandingInputSchema, contrastRatio, SHADES } from "../src/branding.js";

describe("branding", () => {
  it("builds an 11-step palette that keeps the chosen colour and gets darker step by step", () => {
    for (const hex of ["#0f766e", "#0055a4", "#e11d48", "#7c3aed", "#ca8a04", "#111111"]) {
      const p = accentPalette(hex);
      expect(Object.keys(p).map(Number)).toEqual([...SHADES]);
      expect(Object.values(p)).toContain(hex);
      const lum = SHADES.map((s) => contrastRatio(p[s], "#000000"));
      for (let i = 1; i < lum.length; i++) expect(lum[i]!).toBeLessThanOrEqual(lum[i - 1]! + 0.05);
      for (const v of Object.values(p)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("keeps white text readable on the button shade for typical brand colours", () => {
    for (const hex of ["#0f766e", "#0055a4", "#e11d48", "#7c3aed", "#16a34a"])
      expect(contrastRatio(accentPalette(hex)[600], "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  it("accepts image data URLs and rejects other logos", () => {
    const ok = { name: "Acme ISMS", tagline: null, accent: "#123456", logoDark: null, hidePoweredBy: true };
    expect(
      brandingInputSchema.safeParse({ ...ok, logo: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" }).success,
    ).toBe(true);
    expect(brandingInputSchema.safeParse({ ...ok, logo: "https://evil.example/logo.png" }).success).toBe(
      false,
    );
    expect(brandingInputSchema.safeParse({ ...ok, logo: "data:text/html;base64,PHNjcmlwdD4=" }).success).toBe(
      false,
    );
    expect(brandingInputSchema.safeParse({ ...ok, logo: null, accent: "teal" }).success).toBe(false);
  });
});

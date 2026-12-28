/**
 * White-labelling: product name, tagline, accent colour and logo.
 *
 * Precedence: settings saved by an administrator (Admin → Branding) > installation defaults (server BRAND_* or
 * build-time VITE_BRAND_* variables, passed in as the "brandingDefaults" kernel service) > Fathom.
 * An installation can lock branding so administrators cannot change it (e.g. a reseller's hosted offering).
 */
import { z } from "zod";
import { defineOp, type OpContext } from "./kernel.js";
import { getOrg, ORG_ID, type OrgRow } from "./ops/system.js";
import { AppError } from "./util.js";

export interface Branding {
  name: string;
  tagline: string | null;
  /** #rrggbb; the palette is derived from it. */
  accent: string;
  /** data: URL (PNG, SVG, JPEG or WebP) or null for the built-in mark. */
  logo: string | null;
  /** Optional variant for dark mode. */
  logoDark: string | null;
  /** Hide "Powered by Fathom" in the footer of the sign-in page. */
  hidePoweredBy: boolean;
}

export const DEFAULT_BRANDING: Branding = {
  name: "Fathom",
  tagline: "Information security management",
  accent: "#0f766e",
  logo: null,
  logoDark: null,
  hidePoweredBy: false,
};

export const MAX_LOGO_BYTES = 256 * 1024;
const LOGO_RE = /^data:image\/(png|svg\+xml|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export const logoSchema = z
  .string()
  .max(Math.ceil((MAX_LOGO_BYTES * 4) / 3) + 64, "Logo is larger than 256 KB")
  .regex(LOGO_RE, "Logo must be a PNG, SVG, JPEG or WebP image")
  .nullable();

export const brandingInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  tagline: z.string().trim().max(80).nullable(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #0f766e"),
  logo: logoSchema,
  logoDark: logoSchema,
  hidePoweredBy: z.boolean(),
});

export interface BrandingDefaults extends Partial<Branding> {
  /** Administrators cannot change branding. */
  locked?: boolean;
}

export async function resolveBranding(
  ctx: OpContext,
): Promise<Branding & { locked: boolean; customised: boolean }> {
  const defaults = ctx.kernel.service<BrandingDefaults>("brandingDefaults") ?? {};
  const base: Branding = { ...DEFAULT_BRANDING, ...stripUndefined(defaults) };
  const org = await ctx.store.table<OrgRow>("organization").get(ORG_ID);
  const saved = defaults.locked
    ? undefined
    : (org?.settings as { branding?: Partial<Branding> } | null)?.branding;
  return { ...base, ...stripUndefined(saved ?? {}), locked: !!defaults.locked, customised: !!saved };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(o).filter(([k, v]) => v !== undefined && k !== "locked"),
  ) as Partial<T>;
}

export const brandingOps = [
  defineOp({
    name: "branding.get",
    method: "GET",
    path: "/branding",
    permission: null, // the sign-in page needs it
    input: z.object({}),
    async handler(ctx) {
      const b = await resolveBranding(ctx);
      return { ...b, palette: accentPalette(b.accent) };
    },
  }),
  defineOp({
    name: "branding.update",
    method: "PUT",
    path: "/branding",
    permission: "admin.org",
    input: brandingInputSchema.partial().extend({ reset: z.boolean().optional() }),
    async handler(ctx, { reset, ...patch }) {
      const current = await resolveBranding(ctx);
      if (current.locked)
        throw new AppError(
          "branding_locked",
          "Branding is set by the installation and cannot be changed here",
          403,
        );
      const org = await getOrg(ctx);
      const settings = { ...(org.settings ?? {}) } as Record<string, unknown>;
      const before = settings.branding;
      if (reset) delete settings.branding;
      else settings.branding = { ...((settings.branding as object) ?? {}), ...patch };
      await ctx.store.table("organization").update(ORG_ID, ctx.stamp({ settings }));
      // Logos are not copied into the audit log (size); record whether they changed.
      const summary = (b: unknown) => {
        const x = (b ?? {}) as Partial<Branding>;
        return { ...x, logo: x.logo ? "(image)" : x.logo, logoDark: x.logoDark ? "(image)" : x.logoDark };
      };
      await ctx.audit(reset ? "branding.reset" : "branding.update", "organization", ORG_ID, {
        from: summary(before),
        to: summary(settings.branding),
      });
      const b = await resolveBranding(ctx);
      return { ...b, palette: accentPalette(b.accent) };
    },
  }),
];

// ---------------------------------------------------------------------------------------------------------------
// Palette: OKLCH-based shades 50–950 from one colour. The given colour is used unchanged at the shade whose
// lightness is closest; the others keep its hue with chroma tapered towards the light and dark ends.

export const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
export type Shade = (typeof SHADES)[number];
const L_STEPS: Record<Shade, number> = {
  50: 0.975,
  100: 0.945,
  200: 0.89,
  300: 0.81,
  400: 0.715,
  500: 0.62,
  600: 0.53,
  700: 0.465,
  800: 0.405,
  900: 0.35,
  950: 0.26,
};
const C_SCALE: Record<Shade, number> = {
  50: 0.12,
  100: 0.25,
  200: 0.45,
  300: 0.7,
  400: 0.9,
  500: 1,
  600: 1,
  700: 0.95,
  800: 0.85,
  900: 0.75,
  950: 0.65,
};

export function accentPalette(hex: string): Record<Shade, string> {
  const [L, C, H] = rgbToOklch(hexToRgb(hex));
  const nearest = SHADES.reduce(
    (a, s) => (Math.abs(L_STEPS[s] - L) < Math.abs(L_STEPS[a] - L) ? s : a),
    SHADES[0] as Shade,
  );
  const out = {} as Record<Shade, string>;
  for (const s of SHADES)
    out[s] = s === nearest ? hex.toLowerCase() : rgbToHex(oklchToRgbInGamut(L_STEPS[s], C * C_SCALE[s], H));
  return out;
}

/** WCAG contrast ratio between two colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = hexToRgb(hex).map((c) =>
      c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
    ) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function rgbToHex(rgb: [number, number, number]): string {
  return `#${rgb
    .map((c) =>
      Math.round(Math.min(1, Math.max(0, c)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function rgbToOklch([r0, g0, b0]: [number, number, number]): [number, number, number] {
  const [r, g, b] = [toLinear(r0), toLinear(g0), toLinear(b0)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}

function oklchToLinear(L: number, C: number, H: number): [number, number, number] {
  const a = C * Math.cos(H);
  const b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** Reduces chroma until the colour fits in sRGB, keeping lightness and hue. */
function oklchToRgbInGamut(L: number, C: number, H: number): [number, number, number] {
  let c = C;
  for (let i = 0; i < 30; i++) {
    const lin = oklchToLinear(L, c, H);
    if (lin.every((x) => x >= -1e-4 && x <= 1 + 1e-4)) return lin.map(toGamma) as [number, number, number];
    c *= 0.9;
  }
  return oklchToLinear(L, 0, H).map(toGamma) as [number, number, number];
}

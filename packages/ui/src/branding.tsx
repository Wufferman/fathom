import { createContext, useContext, useEffect, type ReactNode } from "react";
import { DEFAULT_BRANDING, accentPalette, type Branding, type Shade } from "@fathom/core";
import { cx } from "./components.js";
import { useOp } from "./api.js";

export interface BrandingInfo extends Branding {
  palette: Record<Shade, string>;
  locked: boolean;
  customised: boolean;
}

const fallback: BrandingInfo = {
  ...DEFAULT_BRANDING,
  palette: accentPalette(DEFAULT_BRANDING.accent),
  locked: false,
  customised: false,
};
const Ctx = createContext<BrandingInfo>(fallback);

/** Current product name, colours and logo (white-labelling). */
export function useBranding(): BrandingInfo {
  return useContext(Ctx);
}

/** The built-in mark: three depth lines on the accent colour. `fill` defaults to the live accent CSS variable. */
export function defaultMarkSvg(fill = "var(--color-accent-700)"): string {
  const wave = (y: number, o: number) =>
    `<path d="M7 ${y}c3-2.6 6-2.6 9 0s6 2.6 9 0" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity="${o}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${fill}"/>${wave(11, 1)}${wave(17, 0.75)}${wave(23, 0.5)}</svg>`;
}

export const STORAGE_KEY = "fathom-brand";

/** Applies branding to the document: CSS palette, title, favicon, theme colour; caches it for the next first paint. */
function apply(b: BrandingInfo) {
  const root = document.documentElement;
  const vars: Record<string, string> = {};
  for (const [shade, hex] of Object.entries(b.palette)) vars[`--color-accent-${shade}`] = hex;
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  const favicon = b.logo ?? `data:image/svg+xml,${encodeURIComponent(defaultMarkSvg(b.palette[700]))}`;
  let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.href = favicon;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", b.palette[700]);
  document.title = b.name;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ vars, name: b.name, favicon, theme: b.palette[700] }));
  } catch {
    /* storage unavailable */
  }
}

export function BrandingProvider({ children }: { children: ReactNode }) {
  const q = useOp<BrandingInfo>("branding.get", {}, { staleTime: 5 * 60_000 });
  const value = q.data ?? fallback;
  useEffect(() => {
    if (q.data) apply(q.data);
  }, [q.data]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Logo (custom image, with optional dark-mode variant) or the built-in mark. */
export function BrandMark({
  size = 28,
  className,
  preview,
}: {
  size?: number;
  className?: string;
  preview?: Pick<Branding, "logo" | "logoDark" | "name">;
}) {
  const b = useBranding();
  const src = preview ?? b;
  if (src.logo)
    return (
      <span className={cx("inline-flex shrink-0 items-center", className)} style={{ height: size }}>
        <img
          src={src.logo}
          alt={src.name}
          style={{ height: size, maxWidth: size * 5 }}
          className={cx("object-contain", src.logoDark && "dark:hidden")}
        />
        {src.logoDark && (
          <img
            src={src.logoDark}
            alt={src.name}
            style={{ height: size, maxWidth: size * 5 }}
            className="hidden object-contain dark:block"
          />
        )}
      </span>
    );
  return (
    <span
      aria-hidden
      className={cx("inline-block shrink-0", className)}
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: defaultMarkSvg() }}
    />
  );
}

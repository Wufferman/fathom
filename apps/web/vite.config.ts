import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

/**
 * Writes .br and .gz next to each built script, style and SVG, compressed once at build time, so the server sends
 * them as they are (preCompressed) instead of the full size: the app loads about a quarter of the bytes.
 */
function precompress(): Plugin {
  let outDir = "dist";
  return {
    name: "fathom-precompress",
    apply: "build",
    configResolved(c) {
      outDir = c.build.outDir;
    },
    closeBundle() {
      const walk = (dir: string): string[] =>
        readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
          e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
        );
      for (const file of walk(outDir).filter((f) => /\.(js|css|svg|wasm)$/.test(f))) {
        const body = readFileSync(file);
        if (body.length < 1024) continue;
        writeFileSync(`${file}.gz`, gzipSync(body, { level: 9 }));
        writeFileSync(
          `${file}.br`,
          brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }),
        );
      }
    },
  };
}

// White-labelling at build time (used by the in-browser build; the server reads BRAND_* at run time):
// VITE_BRAND_NAME, VITE_BRAND_TAGLINE, VITE_BRAND_ACCENT (#rrggbb), VITE_BRAND_LOGO_FILE (png/svg/jpg/webp).
process.env.VITE_BRAND_NAME ||= "Fathom";
const LOGO_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};
const logoFile = process.env.VITE_BRAND_LOGO_FILE;
const logo = logoFile
  ? `data:${LOGO_TYPES[extname(logoFile).toLowerCase()] ?? "image/png"};base64,${readFileSync(logoFile).toString("base64")}`
  : "";

// VITE_RUNTIME=local builds the zero-install demo (all data in IndexedDB); VITE_BASE sets the GitHub Pages sub-path.
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react(), tailwind(), precompress()],
  define: {
    "import.meta.env.VITE_RUNTIME": JSON.stringify(process.env.VITE_RUNTIME ?? "server"),
    "import.meta.env.VITE_BRAND_LOGO": JSON.stringify(logo),
  },
  server: { port: 5173, proxy: { "/api": "http://localhost:8080" } },
  optimizeDeps: { exclude: ["sql.js"] },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "@tanstack/react-query", "wouter", "i18next", "react-i18next"],
        },
      },
    },
  },
});

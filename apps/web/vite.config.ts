import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
import { extname } from "node:path";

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
  plugins: [react(), tailwind()],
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

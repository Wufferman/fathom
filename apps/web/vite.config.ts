import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

// VITE_RUNTIME=local builds the zero-install demo (all data in IndexedDB); VITE_BASE sets the GitHub Pages sub-path.
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react(), tailwind()],
  define: { "import.meta.env.VITE_RUNTIME": JSON.stringify(process.env.VITE_RUNTIME ?? "server") },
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

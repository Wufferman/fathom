import { build } from "esbuild";
await build({
  entryPoints: ["src/main.ts", "src/cli.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outdir: "dist",
  sourcemap: true,
  // native / optional drivers stay external and are installed in the image
  external: ["better-sqlite3", "@node-rs/argon2", "pg", "mysql2", "pg-native"],
  banner: { js: "import{createRequire}from'module';const require=createRequire(import.meta.url);" },
});
console.log("server built");

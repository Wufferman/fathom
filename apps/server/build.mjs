import { rmSync } from "node:fs";
import { build } from "esbuild";

rmSync("dist", { recursive: true, force: true });
// Everything the server needs goes in the bundle: the image has no node_modules, so nothing is installed for it. In
// pieces, so that a driver (PostgreSQL, MySQL) is only read where it is used.
await build({
  entryPoints: ["src/main.ts", "src/cli.ts"],
  bundle: true,
  splitting: true,
  platform: "node",
  format: "esm",
  target: "node24",
  outdir: "dist",
  sourcemap: true,
  // pg looks for this faster driver in C and does without it.
  external: ["pg-native"],
  banner: {
    js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);',
  },
});
console.log("server built");

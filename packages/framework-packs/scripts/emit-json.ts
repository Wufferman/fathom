import { mkdirSync, writeFileSync } from "node:fs";
import { ALL_PACKS } from "../src/index.js";
mkdirSync(new URL("../dist", import.meta.url), { recursive: true });
for (const p of ALL_PACKS) {
  const file = p.urn.replace(/^urn:kestrel:/, "").replace(/[:]/g, "_") + ".json";
  writeFileSync(new URL(`../dist/${file}`, import.meta.url), JSON.stringify(p, null, 2));
}
console.log(`Wrote ${ALL_PACKS.length} packs to dist/`);

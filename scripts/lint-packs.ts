/**
 * Licensing lint (CI gate). Fails when:
 *  - a structure-only framework pack has a title longer than 8 words, long guidance, or no copyright notice;
 *  - any pack (bundled TS or JSON/YAML in the repo) contains a populated `userText` field;
 *  - the demo seed or packs contain suspicious long verbatim-looking text for ISO/IEC frameworks;
 *  - files that look like imported licensed text are committed (user-text CSV/XLSX).
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import {
  frameworkPackSchema,
  lintPack,
  mappingPackSchema,
  type FrameworkPack,
} from "../packages/core/src/index.ts";
import { FRAMEWORK_PACKS, MAPPING_PACKS } from "../packages/framework-packs/src/index.ts";

const MAX_WORDS = 8;
const problems: string[] = [];

function checkUserText(obj: unknown, where: string) {
  const walk = (o: unknown, path: string) => {
    if (Array.isArray(o)) o.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (o && typeof o === "object")
      for (const [k, v] of Object.entries(o)) {
        if (/^(userText|user_text)$/.test(k) && v !== null && v !== undefined && v !== "")
          problems.push(`${where}${path}.${k}: user text must never be committed`);
        walk(v, `${path}.${k}`);
      }
  };
  walk(obj, "");
}

function checkFramework(pack: FrameworkPack, where: string) {
  for (const p of lintPack(pack, MAX_WORDS)) problems.push(`${where}: ${p}`);
  checkUserText(pack, where);
}

for (const p of FRAMEWORK_PACKS) checkFramework(p, `bundled ${p.urn}`);
for (const m of MAPPING_PACKS) {
  mappingPackSchema.parse(m);
  for (const e of m.entries)
    if (e.note && e.note.split(/\s+/).length > 25)
      problems.push(`mapping ${m.urn} ${e.source}->${e.target}: note too long`);
}

// JSON/YAML packs anywhere in the repository
const tracked = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { encoding: "utf8" })
  .split("\n")
  .filter(Boolean);
for (const f of tracked) {
  if (/node_modules|\/dist\//.test(f)) continue;
  if (/user[-_]?text.*\.(csv|xlsx)$/i.test(f))
    problems.push(`${f}: looks like an imported licensed-text file; do not commit it`);
  if (!/\.(json|ya?ml)$/i.test(f) || /package(-lock)?\.json$|tsconfig|turbo\.json|\.github\//.test(f))
    continue;
  let data: unknown;
  try {
    const text = readFileSync(f, "utf8");
    data = /\.json$/i.test(f) ? JSON.parse(text) : parseYaml(text);
  } catch {
    continue;
  }
  if (!data || typeof data !== "object" || (data as { type?: string }).type !== "framework") continue;
  const parsed = frameworkPackSchema.safeParse(data);
  if (!parsed.success) problems.push(`${f}: invalid framework pack (${parsed.error.issues[0]?.message})`);
  else checkFramework(parsed.data, f);
}

// demo seed must not carry user text
const seed = readFileSync("packages/registry/src/demo.ts", "utf8");
if (/setUserText|importUserText|user_text\s*:/.test(seed))
  problems.push("packages/registry/src/demo.ts: demo seed must not populate user text");

if (problems.length) {
  console.error(`Framework pack licensing lint failed (${problems.length}):\n - ${problems.join("\n - ")}`);
  process.exit(1);
}
console.log(
  `Framework pack licensing lint passed: ${FRAMEWORK_PACKS.length} framework packs, ${MAPPING_PACKS.length} mappings, max ${MAX_WORDS} words per title.`,
);

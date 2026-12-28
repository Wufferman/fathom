// Regenerates LICENSES-THIRD-PARTY.md from the production dependency tree: node scripts/third-party-licenses.mjs
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const data = JSON.parse(
  execFileSync("pnpm", ["licenses", "list", "--prod", "--json"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }),
);
const notes = {
  lightningcss: "Build-time only (Tailwind CSS compiler); not shipped in the runtime bundle.",
  buffers:
    "No licence in package.json, README or files (reviewed in M12). Transitive via exceljs → unzipper → binary and included in the exceljs browser bundle. Open item before 1.0: licence statement from upstream or replacement.",
  jszip: "Used under the MIT option of its dual license.",
  dompurify: "Used under the Apache-2.0 option of its dual license.",
};
const rows = [];
for (const [license, pkgs] of Object.entries(data))
  for (const p of pkgs)
    rows.push({ name: p.name, versions: p.versions.join(", "), license, homepage: p.homepage ?? "" });
rows.sort((a, b) => a.name.localeCompare(b.name));
const counts = Object.entries(data)
  .map(([l, p]) => `| ${l} | ${p.length} |`)
  .join("\n");
const body = rows
  .map(
    (r) => `| ${r.name} | ${r.versions} | ${r.license} | ${notes[r.name.replace(/-linux.*$/, "")] ?? ""} |`,
  )
  .join("\n");
writeFileSync(
  "LICENSES-THIRD-PARTY.md",
  `# Third-party licenses

Fathom is licensed under Apache-2.0 (see LICENSE). It depends on the open-source packages listed below
(production dependency tree of all workspace packages, generated with \`node scripts/third-party-licenses.mjs\`).
Full license texts are included in each package's distribution.

No copyleft (GPL/AGPL) package is used under a copyleft-only license. MPL-2.0 components are build-time only.

## Summary

| License | Packages |
| --- | --- |
${counts}

## Packages

| Package | Version(s) | License | Note |
| --- | --- | --- | --- |
${body}

## Content

Framework packs contain only identifiers, hierarchy and short paraphrased titles of ISO/IEC standards plus a
copyright notice; no standard text is distributed. See docs/FRAMEWORK_PACKS.md.
`,
);
console.log(`LICENSES-THIRD-PARTY.md: ${rows.length} packages`);

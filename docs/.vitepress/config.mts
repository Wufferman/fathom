import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitepress";

// Built from the Markdown in docs/ as it is (ADR-013). DOCS_BASE is set by the Pages workflow.
const dir = (sub: string) => fileURLToPath(new URL(`../${sub}`, import.meta.url));
const plans = readdirSync(dir("plans"))
  .filter((f) => /^M\d+\.md$/.test(f))
  .sort((a, b) => Number(a.slice(1, -3)) - Number(b.slice(1, -3)))
  .map((f) => ({ text: f.slice(0, -3), link: `/plans/${f.slice(0, -3)}` }));
const adrs = readdirSync(dir("adr"))
  .filter((f) => /^\d{3}-.*\.md$/.test(f))
  .sort()
  .map((f) => ({ text: `ADR-${f.slice(0, 3)}`, link: `/adr/${f.slice(0, -3)}` }));

// Links that leave docs/ (README, SECURITY.md, source files) point at the repository on GitHub instead.
const repo = `https://github.com/${process.env.GITHUB_REPOSITORY ?? "Wufferman/fathom"}`;
const branch = process.env.DOCS_BRANCH ?? "main";

export default defineConfig({
  title: "Fathom",
  description: "Documentation for Fathom, a modular information security management system.",
  base: process.env.DOCS_BASE ?? "/",
  cleanUrls: false,
  lastUpdated: false,
  ignoreDeadLinks: [/^https?:\/\/localhost/],
  markdown: {
    config(md) {
      md.core.ruler.push("repo-links", (state) => {
        const depth = (state.env.relativePath as string).split("/").length - 1;
        for (const tok of state.tokens)
          for (const child of tok.children ?? []) {
            const href = child.type === "link_open" ? child.attrGet("href") : null;
            if (!href || /^[a-z]+:|^#/.test(href)) continue;
            const ups = href.match(/^(\.\.\/)+/)?.[0].length ?? 0;
            if (ups / 3 > depth) child.attrSet("href", `${repo}/blob/${branch}/${href.slice(depth * 3 + 3)}`);
          }
      });
    },
  },
  head: [
    [
      "link",
      {
        rel: "icon",
        href: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23186760'/%3E%3C/svg%3E",
      },
    ],
  ],
  themeConfig: {
    nav: [
      { text: "Guide", link: "/DEPLOYMENT" },
      { text: "Architecture", link: "/ARCHITECTURE" },
      { text: "Decisions", link: "/adr/README" },
      { text: "Milestones", link: "/plans/README" },
    ],
    sidebar: [
      {
        text: "Operate",
        items: [
          { text: "Deployment", link: "/DEPLOYMENT" },
          { text: "Authentication", link: "/AUTHENTICATION" },
          { text: "CVE watch", link: "/VULNERABILITIES" },
          { text: "Phishing training", link: "/PHISHING" },
          { text: "White-labelling", link: "/WHITE-LABELLING" },
          { text: "Security headers", link: "/SECURITY-HEADERS" },
          { text: "Atrium", link: "/ATRIUM" },
        ],
      },
      {
        text: "Extend",
        items: [
          { text: "Architecture", link: "/ARCHITECTURE" },
          { text: "Modules", link: "/MODULES" },
          { text: "Framework packs", link: "/FRAMEWORK_PACKS" },
          { text: "QMS connectors", link: "/CONNECTORS" },
        ],
      },
      { text: "Decisions", collapsed: true, items: [{ text: "Index", link: "/adr/README" }, ...adrs] },
      { text: "Milestones", collapsed: true, items: [{ text: "Overview", link: "/plans/README" }, ...plans] },
    ],
    search: { provider: "local" },
    outline: { level: [2, 3] },
  },
});

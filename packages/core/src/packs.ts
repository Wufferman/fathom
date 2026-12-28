import { z } from "zod";

/** Importable framework content. See docs/FRAMEWORK_PACKS.md. */
export const packNodeSchema: z.ZodType<PackNode> = z.lazy(() =>
  z.object({
    refId: z.string(),
    title: z.string(),
    kind: z.enum(["clause", "control", "section", "info"]),
    assessable: z.boolean().optional(),
    tags: z.array(z.string()).optional(),
    guidance: z.string().optional(),
    children: z.array(packNodeSchema).optional(),
  }),
);

export interface PackNode {
  refId: string;
  title: string;
  kind: "clause" | "control" | "section" | "info";
  assessable?: boolean;
  tags?: string[];
  guidance?: string;
  children?: PackNode[];
}

export const frameworkPackSchema = z.object({
  type: z.literal("framework"),
  urn: z.string(),
  refId: z.string(),
  name: z.string(),
  version: z.string(),
  packVersion: z.string(),
  provider: z.string().optional(),
  copyright: z.string(),
  license: z.string(),
  /** "structure-only" packs must obey the title word limit (licensing lint). */
  contentPolicy: z.enum(["structure-only", "full-text"]),
  description: z.string().optional(),
  nodes: z.array(packNodeSchema),
  checklist: z
    .array(
      z.object({
        key: z.string(),
        clause: z.string(),
        title: z.string(),
        suggestedDocType: z.string().optional(),
      }),
    )
    .optional(),
  translations: z
    .record(z.string(), z.object({ name: z.string().optional(), titles: z.record(z.string(), z.string()) }))
    .optional(),
});
export type FrameworkPack = z.infer<typeof frameworkPackSchema>;

export const mappingPackSchema = z.object({
  type: z.literal("mapping"),
  urn: z.string(),
  name: z.string(),
  packVersion: z.string(),
  source: z.string(),
  target: z.string(),
  copyright: z.string().optional(),
  entries: z.array(
    z.object({
      source: z.string(),
      target: z.string(),
      relationship: z.enum(["equal", "subset", "superset", "intersect", "related"]),
      note: z.string().optional(),
    }),
  ),
});
export type MappingPack = z.infer<typeof mappingPackSchema>;

export const nodeUrn = (packUrn: string, refId: string) => `${packUrn}:${refId}`;

export function flattenPack(pack: FrameworkPack): (PackNode & { parentRef: string | null; sort: number })[] {
  const out: (PackNode & { parentRef: string | null; sort: number })[] = [];
  const walk = (nodes: PackNode[], parent: string | null) => {
    for (const n of nodes) {
      out.push({ ...n, parentRef: parent, sort: out.length });
      if (n.children) walk(n.children, n.refId);
    }
  };
  walk(pack.nodes, null);
  return out;
}

/** Licensing lint: structure-only packs may only carry short paraphrased titles and no guidance prose. */
export function lintPack(pack: FrameworkPack, maxWords = 8): string[] {
  const problems: string[] = [];
  if (!pack.copyright.trim()) problems.push(`${pack.urn}: missing copyright notice`);
  if (pack.contentPolicy !== "structure-only") return problems;
  for (const n of flattenPack(pack)) {
    const words = n.title.trim().split(/\s+/).length;
    if (words > maxWords) problems.push(`${pack.urn} ${n.refId}: title has ${words} words (max ${maxWords})`);
    if (n.guidance && n.guidance.trim().split(/\s+/).length > 40)
      problems.push(`${pack.urn} ${n.refId}: guidance too long for a structure-only pack`);
  }
  for (const [lang, t] of Object.entries(pack.translations ?? {}))
    for (const [ref, title] of Object.entries(t.titles))
      if (title.trim().split(/\s+/).length > maxWords)
        problems.push(`${pack.urn} [${lang}] ${ref}: translated title too long`);
  return problems;
}

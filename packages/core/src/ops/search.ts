import { z } from "zod";
import type { EntityDef } from "../entity.js";
import { defineOp, type OpContext } from "../kernel.js";
import { AppError } from "../util.js";

export interface RecordHit {
  title: string;
  /** A path in Fathom. */
  href: string;
  /** What it is, in small letters: "risk", "document", … */
  type: string;
  snippet?: string;
}

type Hit = RecordHit & { rank: number };

/** Text that must hold every word; words in the title count for more. */
function match(words: string[], title: string, rest: unknown[]): number | null {
  const t = title.toLowerCase();
  if (words.every((w) => t.includes(w))) return t.startsWith(words[0]!) ? 0 : 1;
  const all = `${t} ${rest.filter((v) => typeof v === "string").join(" ")}`.toLowerCase();
  return words.every((w) => all.includes(w)) ? 2 : null;
}

/** An area's records, or none when the person may not see it. */
async function visible(ctx: OpContext, op: string): Promise<Record<string, unknown>[]> {
  try {
    return await ctx.call<Record<string, unknown>[]>(op, {});
  } catch (e) {
    if (e instanceof AppError && e.status === 403) return [];
    throw e;
  }
}

async function searchRecords(ctx: OpContext, q: string, limit: number): Promise<RecordHit[]> {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits: Hit[] = [];
  const add = (hit: RecordHit, rest: unknown[]) => {
    const rank = hit.title ? match(words, hit.title, rest) : null;
    if (rank !== null)
      hits.push({ ...hit, title: hit.title.slice(0, 200), snippet: hit.snippet?.slice(0, 500), rank });
  };

  for (const m of ctx.kernel.enabledModules())
    for (const def of (m as { entities?: EntityDef[] }).entities ?? []) {
      const textual = def.fields.filter((f) => ["text", "longtext", "enum", "tags"].includes(f.type));
      for (const r of await visible(ctx, `${def.type}.list`)) {
        const listed = textual
          .filter((f) => f.list && f.name !== def.titleField && typeof r[f.name] === "string" && r[f.name])
          .map((f) => `${f.label}: ${String(r[f.name])}`);
        add(
          {
            title: String(r[def.titleField] ?? "").trim(),
            href: `${def.route}/${String(r.id)}`,
            type: def.label.toLowerCase(),
            snippet: [def.label, ...listed].join(" · "),
          },
          textual.map((f) => (Array.isArray(r[f.name]) ? (r[f.name] as unknown[]).join(" ") : r[f.name])),
        );
      }
    }

  for (const d of await visible(ctx, "documents.list"))
    add(
      {
        title: String(d.title ?? "").trim(),
        href: `/documents/${String(d.id)}`,
        type: "document",
        snippet: ["Document", d.doc_type, d.status]
          .map((v) => (v ? String(v).replace(/_/g, " ") : ""))
          .filter(Boolean)
          .join(" · "),
      },
      [d.doc_type],
    );
  for (const t of await visible(ctx, "tasks.list"))
    add(
      {
        title: String(t.title ?? "").trim(),
        href: `/tasks/${String(t.id)}`,
        type: "task",
        snippet: ["Task", String(t.status ?? "").replace(/_/g, " ")].filter(Boolean).join(" · "),
      },
      [t.description],
    );
  for (const r of await visible(ctx, "requirements.list"))
    add(
      {
        title: `${String(r.refId ?? "")} ${String(r.title ?? "")}`.trim(),
        href: `/requirements/${String(r.id)}`,
        type: "requirement",
        snippet: "Requirement",
      },
      [],
    );

  return hits
    .sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title, undefined, { numeric: true }))
    .slice(0, limit)
    .map(({ rank: _rank, ...r }) => r);
}

export const searchOps = [
  defineOp({
    name: "records.search",
    summary: "Find records of any kind by the words in them",
    method: "GET",
    path: "/search",
    input: z.object({
      q: z.string().trim().min(1).max(200),
      limit: z.coerce.number().int().min(1).max(50).default(20),
    }),
    handler: async (ctx, { q, limit }) => ({ results: await searchRecords(ctx, q, limit) }),
  }),
];

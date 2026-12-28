import { z } from "zod";
import { defineOp, loadRequirements, type FrameworkRow, type ModuleManifest } from "@fathom/core";

/**
 * Coverage of a target framework through mappings from a source framework:
 * a target node is "covered" when at least one mapped source node is implemented.
 */
export const frameworkMappingModule: ModuleManifest = {
  id: "framework-mapping",
  version: "0.1.0",
  displayName: "Framework mapping",
  description:
    "Crosswalks between frameworks and a coverage heatmap: implement once, show coverage everywhere.",
  category: "governance",
  migrations: [],
  permissions: [{ id: "mapping.read", description: "View crosswalks and coverage" }],
  ops: [
    defineOp({
      name: "mapping.coverage",
      method: "GET",
      path: "/mapping/coverage",
      permission: "requirements.read",
      input: z.object({}),
      async handler(ctx) {
        const fws = await ctx.store.table<FrameworkRow>("framework").list({ enabled: true });
        const reqs = await loadRequirements(ctx);
        const byUrn = new Map(reqs.map((r) => [r.urn, r]));
        const maps = await ctx.store.table("mapping").list();
        const result = [];
        for (const target of fws) {
          const targets = reqs.filter((r) => r.frameworkId === target.id && r.assessable);
          if (!targets.length) continue;
          const nodes = targets.map((t) => {
            const sources = maps
              .filter((m) => m.target_urn === t.urn || m.source_urn === t.urn)
              .map((m) => byUrn.get(String(m.target_urn === t.urn ? m.source_urn : m.target_urn)))
              .filter((x): x is NonNullable<typeof x> => !!x && x.frameworkId !== target.id);
            const direct = t.status === "implemented";
            const viaMapping = sources.some((s) => s.status === "implemented");
            return {
              id: t.id,
              refId: t.refId,
              title: t.title,
              direct,
              viaMapping,
              sources: sources.map((s) => ({
                id: s.id,
                refId: s.refId,
                status: s.status,
                frameworkId: s.frameworkId,
              })),
            };
          });
          result.push({
            framework: { id: target.id, name: target.name },
            total: nodes.length,
            direct: nodes.filter((n) => n.direct).length,
            covered: nodes.filter((n) => n.direct || n.viaMapping).length,
            mapped: nodes.filter((n) => n.sources.length).length,
            nodes,
          });
        }
        return result;
      },
    }),
  ],
};
export default frameworkMappingModule;

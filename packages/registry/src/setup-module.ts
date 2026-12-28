import { z } from "zod";
import {
  AppError,
  defineOp,
  getOrg,
  type FrameworkRow,
  type ModuleManifest,
  type NodeRow,
} from "@fathom/core";
import {
  ALL_PACKS,
  FRAMEWORK_PACKS,
  MAPPING_PACKS,
  STARTER_TEMPLATES,
  packByUrn,
} from "@fathom/framework-packs";

/** Setup wizard, starter templates and bundled framework packs. Always on. */
export const setupModule: ModuleManifest = {
  id: "setup",
  version: "0.1.0",
  displayName: "Setup & framework library",
  description: "First-run wizard, starter templates and the bundled framework pack library.",
  category: "core",
  core: true,
  migrations: [],
  permissions: [],
  ops: [
    defineOp({
      name: "packs.available",
      method: "GET",
      path: "/packs",
      permission: "requirements.read",
      input: z.object({}),
      async handler(ctx) {
        const fws = new Map((await ctx.store.table<FrameworkRow>("framework").list()).map((f) => [f.urn, f]));
        const mappingPacks = new Set((await ctx.store.table("mapping").list()).map((m) => String(m.pack)));
        return {
          frameworks: FRAMEWORK_PACKS.map((p) => ({
            urn: p.urn,
            name: p.name,
            version: p.version,
            packVersion: p.packVersion,
            description: p.description,
            copyright: p.copyright,
            contentPolicy: p.contentPolicy,
            imported: fws.has(p.urn),
            importedVersion: fws.get(p.urn)?.pack_version ?? null,
          })),
          mappings: MAPPING_PACKS.map((p) => ({
            urn: p.urn,
            name: p.name,
            source: p.source,
            target: p.target,
            entries: p.entries.length,
            imported: mappingPacks.has(p.urn),
          })),
          templates: STARTER_TEMPLATES,
        };
      },
    }),
    defineOp({
      name: "packs.importBundled",
      method: "POST",
      path: "/packs/import",
      permission: "admin.frameworks",
      input: z.object({ urn: z.string() }),
      async handler(ctx, { urn }) {
        const pack = packByUrn(urn);
        if (!pack) throw new AppError("unknown_pack", `Unknown pack ${urn}`, 404);
        return ctx.call("frameworks.import", { pack });
      },
    }),
    defineOp({
      name: "setup.complete",
      method: "POST",
      path: "/setup/complete",
      permission: "admin.org",
      mutates: false, // enabling modules runs migrations; each step runs in its own transaction
      input: z.object({
        orgName: z.string().min(1),
        scopeStatement: z.string().optional(),
        companySize: z.string().optional(),
        templateId: z.string(),
        frameworks: z.array(z.string()).min(1),
        modules: z.array(z.string()),
        defaultDepth: z.number().int().min(1).max(3),
        language: z.string().default("en"),
      }),
      async handler(ctx, i) {
        const actor = ctx.actor!;
        const k = ctx.kernel;
        const template = STARTER_TEMPLATES.find((t) => t.id === i.templateId);
        await getOrg(ctx);
        await k.invoke("org.update", { name: i.orgName, scopeStatement: i.scopeStatement ?? null }, actor);
        const fws = await ctx.store.table<FrameworkRow>("framework").list();
        for (const urn of i.frameworks) {
          const pack = packByUrn(urn);
          if (!pack) throw new AppError("unknown_pack", `Unknown pack ${urn}`, 404);
          const existing = fws.find((f) => f.urn === urn);
          if (!existing || existing.pack_version !== pack.packVersion)
            await k.invoke("frameworks.import", { pack }, actor);
          else if (!existing.enabled)
            await k.invoke("frameworks.setEnabled", { id: existing.id, enabled: true }, actor);
        }
        // every bundled crosswalk whose two frameworks are both selected
        for (const m of MAPPING_PACKS)
          if (i.frameworks.includes(m.source) && i.frameworks.includes(m.target))
            await k.invoke("frameworks.import", { pack: m }, actor);
        // modules: enable chosen (with dependencies), disable the rest (data is kept)
        for (const id of i.modules)
          if (k.modules.has(id)) await k.setEnabled(id, true, actor, { withDependencies: true });
        for (const m of k.modules.values())
          if (!m.core && k.isEnabled(m.id) && !i.modules.includes(m.id)) {
            const dependents = [...k.modules.values()].filter(
              (o) => i.modules.includes(o.id) && o.dependsOn?.some((d) => d.id === m.id && !d.optional),
            );
            if (!dependents.length) await k.setEnabled(m.id, false, actor).catch(() => undefined);
          }
        // depth: global default + template rules
        if (i.defaultDepth > 1)
          await k.invoke("depth.bulkApply", { depth: i.defaultDepth, priority: 0 }, actor);
        const fwByUrn = new Map(
          (await ctx.store.table<FrameworkRow>("framework").list()).map((f) => [f.urn, f]),
        );
        for (const r of template?.depthRules ?? []) {
          const fw = r.framework ? fwByUrn.get(r.framework) : undefined;
          if (r.framework && !fw) continue;
          if (r.nodeRef && fw) {
            const node = await ctx.store
              .table<NodeRow>("requirement_node")
              .find({ framework_id: fw.id, ref_id: r.nodeRef });
            if (node)
              await k.invoke("depth.bulkApply", { nodeId: node.id, depth: r.depth, priority: 10 }, actor);
          } else if (r.tag)
            await k.invoke("depth.bulkApply", { tag: r.tag, depth: r.depth, priority: 5 }, actor);
          else if (fw)
            await k.invoke("depth.bulkApply", { frameworkId: fw.id, depth: r.depth, priority: 1 }, actor);
        }
        await k.invoke(
          "org.update",
          {
            settings: {
              setupComplete: true,
              template: i.templateId,
              defaultDepth: i.defaultDepth,
              language: i.language,
              companySize: i.companySize,
            },
          },
          actor,
        );
        await k.invoke("users.updateMe", { locale: i.language }, actor);
        return { ok: true };
      },
    }),
  ],
};

export { ALL_PACKS };

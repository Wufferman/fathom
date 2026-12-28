import { z } from "zod";
import { diffObjects } from "../audit.js";
import type { ExternalDocument, ExternalFolder } from "../connectors.js";
import { defineOp, type OpContext } from "../kernel.js";
import type { Row } from "../store.js";
import { addMonths, AppError, newId, notFound, nowIso } from "../util.js";
import { resolveLinks } from "./links.js";

export interface ExternalRefRow extends Row {
  connector_id: string;
  external_id: string;
  version_id: string | null;
  follow_latest: boolean;
  title: string;
  mime_type: string | null;
  last_seen_version: string | null;
  status: string | null;
  checksum: string | null;
  web_url: string | null;
  pinned_at: string | null;
}

export const DOC_TYPES = [
  "policy",
  "procedure",
  "record",
  "plan",
  "report",
  "standard",
  "evidence",
  "other",
] as const;

const docInput = z.object({
  title: z.string().min(1),
  docType: z.enum(DOC_TYPES).default("other"),
  ownerId: z.string().nullable().optional(),
  classification: z.enum(["public", "internal", "confidential", "restricted"]).nullable().optional(),
  reviewCycleMonths: z.number().int().min(1).max(60).nullable().optional(),
  nextReviewAt: z.string().nullable().optional(),
  status: z.enum(["draft", "in_review", "approved", "retired"]).default("draft"),
  versionLabel: z.string().nullable().optional(),
  body: z.string().nullable().optional(),
});

const toRow = (i: Partial<z.infer<typeof docInput>>) => {
  const r: Record<string, unknown> = {};
  if (i.title !== undefined) r.title = i.title;
  if (i.docType !== undefined) r.doc_type = i.docType;
  if (i.ownerId !== undefined) r.owner_id = i.ownerId;
  if (i.classification !== undefined) r.classification = i.classification;
  if (i.reviewCycleMonths !== undefined) r.review_cycle_months = i.reviewCycleMonths;
  if (i.nextReviewAt !== undefined) r.next_review_at = i.nextReviewAt;
  if (i.status !== undefined) r.status = i.status;
  if (i.versionLabel !== undefined) r.version_label = i.versionLabel;
  if (i.body !== undefined) r.body = i.body;
  return r;
};

function connector(ctx: OpContext, id: string) {
  const c = ctx.kernel.connectors.get(id);
  if (!c) throw new AppError("connector_unavailable", `Connector ${id} is not available`, 404);
  return c;
}

/** Refresh last_seen_version for external refs (used by polling and on demand). */
export async function refreshExternalRefs(ctx: OpContext, connectorId?: string, externalIds?: string[]) {
  const repo = ctx.store.table<ExternalRefRow>("external_ref");
  const refs = await repo.list(connectorId ? { connector_id: connectorId } : {});
  let updated = 0;
  for (const r of refs) {
    if (externalIds && !externalIds.includes(r.external_id)) continue;
    const c = ctx.kernel.connectors.get(r.connector_id);
    if (!c) continue;
    try {
      const d = await c.getDocument(r.external_id);
      if (d.latestVersionId && d.latestVersionId !== r.last_seen_version) {
        await repo.update(r.id, {
          last_seen_version: d.latestVersionId,
          status: d.status ?? r.status,
          updated_at: nowIso(),
        });
        updated++;
      }
    } catch {
      /* connector offline: keep last known state */
    }
  }
  return updated;
}

export const documentOps = [
  defineOp({
    name: "documents.list",
    method: "GET",
    path: "/documents",
    permission: "documents.read",
    input: z.object({ kind: z.enum(["internal", "external"]).optional(), docType: z.string().optional() }),
    async handler(ctx, i) {
      const where: Record<string, unknown> = {};
      if (i.kind) where.kind = i.kind;
      if (i.docType) where.doc_type = i.docType;
      const docs = await ctx.store.table("document").list(where, { orderBy: [{ column: "title" }] });
      const refs = new Map(
        (await ctx.store.table<ExternalRefRow>("external_ref").list()).map((r) => [r.id, r]),
      );
      return docs.map((d) => ({
        ...d,
        externalRef: d.external_ref_id ? (refs.get(String(d.external_ref_id)) ?? null) : null,
      }));
    },
  }),
  defineOp({
    name: "documents.get",
    method: "GET",
    path: "/documents/:id",
    permission: "documents.read",
    input: z.object({ id: z.string() }),
    async handler(ctx, { id }) {
      const d = await ctx.store.table("document").get(id);
      if (!d) throw notFound("Document");
      const externalRef = d.external_ref_id
        ? await ctx.store.table<ExternalRefRow>("external_ref").get(String(d.external_ref_id))
        : null;
      return { ...d, externalRef, links: await resolveLinks(ctx, "document", id) };
    },
  }),
  defineOp({
    name: "documents.create",
    method: "POST",
    path: "/documents",
    permission: "documents.write",
    input: docInput.extend({
      external: z
        .object({
          connectorId: z.string(),
          externalId: z.string(),
          versionId: z.string().nullable().optional(),
          followLatest: z.boolean().default(false),
        })
        .optional(),
    }),
    async handler(ctx, { external, ...i }) {
      let externalRefId: string | null = null;
      let title = i.title;
      if (external) {
        const c = connector(ctx, external.connectorId);
        const d = await c.getDocument(external.externalId);
        const versions = c.listVersions ? await c.listVersions(external.externalId) : [];
        const version = external.followLatest ? null : (external.versionId ?? d.latestVersionId ?? null);
        const v = versions.find((x) => x.versionId === version);
        const ref = ctx.stamp(
          {
            id: newId(),
            connector_id: external.connectorId,
            external_id: external.externalId,
            version_id: version,
            follow_latest: external.followLatest,
            title: d.name,
            mime_type: v?.mimeType ?? d.mimeType ?? null,
            last_seen_version: d.latestVersionId ?? null,
            status: d.status ?? null,
            checksum: v?.checksum ?? null,
            web_url: d.webUrl ?? null,
            pinned_at: version ? nowIso() : null,
          } as ExternalRefRow,
          true,
        );
        await ctx.store.table("external_ref").insert(ref);
        externalRefId = ref.id;
        title = i.title || d.name;
      }
      const row = ctx.stamp(
        {
          id: newId(),
          kind: external ? "external" : "internal",
          ...toRow({ ...i, title }),
          external_ref_id: externalRefId,
          next_review_at:
            i.nextReviewAt ?? (i.reviewCycleMonths ? addMonths(nowIso(), i.reviewCycleMonths) : null),
        } as Row,
        true,
      );
      await ctx.store.table("document").insert(row);
      await ctx.audit("document.create", "document", row.id, { title, external: external ?? null });
      return row;
    },
  }),
  defineOp({
    name: "documents.update",
    method: "PUT",
    path: "/documents/:id",
    permission: "documents.write",
    input: docInput.partial().extend({ id: z.string() }),
    async handler(ctx, { id, ...i }) {
      const repo = ctx.store.table("document");
      const before = await repo.get(id);
      if (!before) throw notFound("Document");
      const patch = toRow(i);
      if (i.status === "approved" && before.status !== "approved") {
        patch.approval = {
          approvedBy: ctx.actor!.userId,
          approvedByName: ctx.actor!.displayName,
          approvedAt: nowIso(),
        };
        const cycle = (i.reviewCycleMonths ?? before.review_cycle_months) as number | null;
        if (cycle) patch.next_review_at = addMonths(nowIso(), cycle);
      }
      await repo.update(id, ctx.stamp(patch));
      await ctx.audit("document.update", "document", id, diffObjects(before, { ...before, ...patch }));
      return { ...before, ...patch };
    },
  }),
  defineOp({
    name: "documents.delete",
    method: "DELETE",
    path: "/documents/:id",
    permission: "documents.write",
    input: z.object({ id: z.string() }),
    async handler(ctx, { id }) {
      const d = await ctx.store.table("document").get(id);
      if (!d) throw notFound("Document");
      await ctx.store.table("document").delete(id);
      if (d.external_ref_id) await ctx.store.table("external_ref").delete(String(d.external_ref_id));
      await ctx.store.table("link").deleteWhere({ from_type: "document", from_id: id });
      await ctx.store.table("link").deleteWhere({ to_type: "document", to_id: id });
      await ctx.audit("document.delete", "document", id, { title: d.title });
      return { ok: true };
    },
  }),
  defineOp({
    name: "externalRefs.update",
    method: "PUT",
    path: "/external-refs/:id",
    permission: "documents.write",
    input: z.object({
      id: z.string(),
      followLatest: z.boolean().optional(),
      versionId: z.string().nullable().optional(),
    }),
    async handler(ctx, i) {
      const repo = ctx.store.table<ExternalRefRow>("external_ref");
      const before = await repo.get(i.id);
      if (!before) throw notFound("External reference");
      const patch: Partial<ExternalRefRow> = {};
      if (i.followLatest !== undefined) patch.follow_latest = i.followLatest;
      if (i.versionId !== undefined) {
        patch.version_id = i.versionId;
        patch.pinned_at = i.versionId ? nowIso() : null;
      }
      if (patch.follow_latest) {
        patch.version_id = null;
        patch.pinned_at = null;
      }
      await repo.update(i.id, ctx.stamp(patch));
      await ctx.audit(
        "external_ref.update",
        "external_ref",
        i.id,
        diffObjects(before, { ...before, ...patch }),
      );
      return { ...before, ...patch };
    },
  }),
  defineOp({
    name: "externalRefs.refresh",
    method: "POST",
    path: "/external-refs/refresh",
    permission: "documents.read",
    input: z.object({ connectorId: z.string().optional(), externalIds: z.array(z.string()).optional() }),
    async handler(ctx, i) {
      return { updated: await refreshExternalRefs(ctx, i.connectorId, i.externalIds) };
    },
  }),
  defineOp({
    name: "connectors.list",
    method: "GET",
    path: "/connectors",
    permission: "documents.read",
    input: z.object({}),
    async handler(ctx) {
      return Promise.all(
        ctx.kernel.connectors
          .list()
          .map(async (c) => ({
            id: c.id,
            kind: c.kind,
            name: c.name,
            capabilities: await c.capabilities().catch(() => []),
          })),
      );
    },
  }),
  defineOp({
    name: "connectors.test",
    method: "POST",
    path: "/connectors/:id/test",
    permission: "admin.connectors",
    mutates: false,
    input: z.object({ id: z.string() }),
    handler: async (ctx, { id }) =>
      connector(ctx, id)
        .testConnection()
        .catch((e: Error) => ({ ok: false, message: e.message })),
  }),
  defineOp({
    name: "connectors.children",
    method: "GET",
    path: "/connectors/:id/children",
    permission: "documents.read",
    input: z.object({ id: z.string(), folderId: z.string().optional(), cursor: z.string().optional() }),
    handler: async (ctx, i): Promise<{ items: (ExternalFolder | ExternalDocument)[]; nextCursor?: string }> =>
      connector(ctx, i.id).listChildren(i.folderId ?? null, i.cursor),
  }),
  defineOp({
    name: "connectors.search",
    method: "GET",
    path: "/connectors/:id/search",
    permission: "documents.read",
    input: z.object({ id: z.string(), q: z.string() }),
    async handler(ctx, i) {
      const c = connector(ctx, i.id);
      if (!c.search) throw new AppError("not_supported", "Search not supported by this connector", 400);
      return c.search(i.q);
    },
  }),
  defineOp({
    name: "connectors.document",
    method: "GET",
    path: "/connectors/:id/documents/:externalId",
    permission: "documents.read",
    input: z.object({ id: z.string(), externalId: z.string() }),
    async handler(ctx, i) {
      const c = connector(ctx, i.id);
      const [document, versions] = await Promise.all([
        c.getDocument(i.externalId),
        c.listVersions ? c.listVersions(i.externalId) : Promise.resolve([]),
      ]);
      return { document, versions };
    },
  }),
];

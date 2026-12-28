import { describe, expect, it } from "vitest";
import type { DocumentSourceConnector, ExternalDocument } from "@fathom/core";

/** Contract tests every DocumentSourceConnector implementation must pass. */
export function runConnectorContract(
  name: string,
  make: () => Promise<DocumentSourceConnector>,
  opts: { expectDocuments?: number } = {},
) {
  describe(`connector contract: ${name}`, () => {
    const docs = async (c: DocumentSourceConnector) => {
      const out: ExternalDocument[] = [];
      const walk = async (folder: string | null, depth: number) => {
        let cursor: string | undefined;
        do {
          const page = await c.listChildren(folder, cursor);
          for (const item of page.items) {
            if (item.kind === "document") out.push(item);
            else if (depth < 4) await walk(item.externalId, depth + 1);
          }
          cursor = page.nextCursor;
        } while (cursor);
      };
      await walk(null, 0);
      return out;
    };

    it("reports capabilities and passes testConnection", async () => {
      const c = await make();
      const caps = await c.capabilities();
      expect(caps).toContain("browse");
      expect(caps).toContain("content");
      expect((await c.testConnection()).ok).toBe(true);
    });

    it("browses folders and finds documents", async () => {
      const c = await make();
      const all = await docs(c);
      expect(all.length).toBeGreaterThanOrEqual(opts.expectDocuments ?? 1);
      for (const d of all) {
        expect(d.externalId).toBeTruthy();
        expect(d.name).toBeTruthy();
      }
    });

    it("getDocument matches browse result and lists versions", async () => {
      const c = await make();
      const [d] = await docs(c);
      const got = await c.getDocument(d!.externalId);
      expect(got.externalId).toBe(d!.externalId);
      if (c.listVersions) {
        const versions = await c.listVersions(d!.externalId);
        expect(versions.length).toBeGreaterThan(0);
        if (got.latestVersionId) expect(versions.map((v) => v.versionId)).toContain(got.latestVersionId);
      }
    });

    it("streams content for latest and a pinned version", async () => {
      const c = await make();
      const [d] = await docs(c);
      const latest = await c.getContent({
        connectorId: c.id,
        externalId: d!.externalId,
        versionId: "latest",
      });
      const bytes = new Uint8Array(await new Response(latest.stream).arrayBuffer());
      expect(bytes.length).toBeGreaterThan(0);
      expect(latest.mimeType).toBeTruthy();
      if (c.listVersions) {
        const [first] = await c.listVersions(d!.externalId);
        const pinned = await c.getContent({
          connectorId: c.id,
          externalId: d!.externalId,
          versionId: first!.versionId,
        });
        expect((await new Response(pinned.stream).arrayBuffer()).byteLength).toBeGreaterThan(0);
      }
    });

    it("change feed returns a cursor and is incremental", async () => {
      const c = await make();
      if (!c.getChanges) return;
      const first = await c.getChanges();
      expect(typeof first.nextCursor).toBe("string");
      const second = await c.getChanges(first.nextCursor);
      expect(second.events.length).toBe(0);
    });
  });
}

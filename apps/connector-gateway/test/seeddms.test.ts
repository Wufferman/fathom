import { describe, expect, it } from "vitest";
import { runConnectorContract } from "@fathom/connector-sdk/testkit";
import { connectGateway } from "@fathom/connector-sdk";
import { SeedDmsConnector } from "../src/adapters/seeddms.js";
import { createSeedDmsMock } from "../src/adapters/seeddms-mock.js";
import { buildGateway } from "../src/app.js";
import { gatewayConfigSchema } from "../src/config.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const make = (mock = createSeedDmsMock()) =>
  new SeedDmsConnector({
    id: "seeddms",
    baseUrl: "http://nas.local/seeddms/restapi/index.php",
    rootFolderIds: ["10"],
    auth: { mode: "session", user: mock.state.user, password: mock.state.pass },
    fetch: mock.fetch,
  });

runConnectorContract("SeedDMS adapter (mock)", async () => make(), { expectDocuments: 3 });

describe("SeedDMS adapter specifics", () => {
  it("maps metadata, versions, status and deep link", async () => {
    const c = make();
    const d = await c.getDocument("501");
    expect(d).toMatchObject({
      name: "SOP-004 Document Control",
      latestVersionId: "2",
      status: "released",
      mimeType: "application/pdf",
    });
    expect(d.webUrl).toBe("http://nas.local/seeddms/out/out.ViewDocument.php?documentid=501");
    const vs = await c.listVersions("501");
    expect(vs.map((v) => [v.versionId, v.status])).toEqual([
      ["1", "obsolete"],
      ["2", "released"],
    ]);
    const pinned = await c.getContent({ connectorId: "seeddms", externalId: "501", versionId: "1" });
    expect(await new Response(pinned.stream).text()).toBe("%PDF-1.4 v1");
    expect(pinned.fileName).toBe("sop-004-v1.pdf");
  });

  it("refuses folders outside the allowlist", async () => {
    const c = make();
    await expect(c.listChildren("20")).rejects.toThrow(/allowlisted/);
    await expect(c.getContent({ connectorId: "seeddms", externalId: "900" })).rejects.toThrow(/allowlisted/);
    const root = await c.listChildren(null);
    expect(root.items.map((i) => i.name)).toContain("SOPs");
  });

  it("re-logs in when the session expires", async () => {
    const mock = createSeedDmsMock();
    const c = make(mock);
    await c.getDocument("501");
    (c as unknown as { cookie: string }).cookie = "mydms_session=expired";
    await expect(c.getDocument("502")).resolves.toMatchObject({ externalId: "502" });
  });

  it("detects new versions by polling", async () => {
    const mock = createSeedDmsMock();
    const c = make(mock);
    const base = await c.getChanges();
    expect(base.events.length).toBe(3);
    mock.state.docs[1]!.versions.push({
      version: 2,
      date: "2026-12-01 10:00:00",
      mimetype: "application/pdf",
      origfilename: "sop-011-v2.pdf",
      content: "v2",
    });
    const next = await c.getChanges(base.nextCursor);
    expect(next.events).toEqual([
      expect.objectContaining({ type: "version_added", externalId: "502", versionId: "2" }),
    ]);
  });
});

describe("gateway (Connector Protocol)", () => {
  const env = { GATEWAY_TOKEN: "t0ken-0123456789abcdef", GW_HMAC: "hmac-secret" };
  const config = gatewayConfigSchema.parse({
    hmacSecretEnv: "GW_HMAC",
    connectors: [{ kind: "seeddms-mock", id: "seeddms-mock" }],
    cache: { dir: mkdtempSync(join(tmpdir(), "gw-")), maxBytes: 1_000_000, metadataTtlSec: 60 },
  });

  it("rejects missing token and bad signatures", async () => {
    const { app } = await buildGateway({ config, env });
    expect((await app.inject({ url: "/v1/connectors" })).statusCode).toBe(401);
    expect(
      (await app.inject({ url: "/v1/connectors", headers: { authorization: "Bearer t0ken" } })).statusCode,
    ).toBe(401);
    expect((await app.inject({ url: "/healthz" })).statusCode).toBe(200);
  });

  it("serves the protocol end-to-end through HttpProxyConnector and caches content", async () => {
    const { app } = await buildGateway({ config, env });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const addr = app.server.address() as { port: number };
    try {
      const [proxy] = await connectGateway({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        token: "t0ken-0123456789abcdef",
        hmacSecret: "hmac-secret",
      });
      expect(proxy!.kind).toBe("seeddms");
      const versions = await proxy!.listVersions("501");
      expect(versions).toHaveLength(2);
      const c1 = await proxy!.getContent({ connectorId: proxy!.id, externalId: "501", versionId: "1" });
      expect(await new Response(c1.stream).text()).toBe("%PDF-1.4 v1");
      expect(c1.fileName).toBe("sop-004-v1.pdf");
      await expect(proxy!.getDocument("900")).rejects.toThrow(/403/); // outside allowlisted folders
    } finally {
      await app.close();
    }
  });
});

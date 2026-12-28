import type {
  ChangeEvent,
  ConnectorCapability,
  ContentResult,
  DocumentSourceConnector,
  ExternalDocument,
  ExternalFolder,
  ExternalItemRef,
  ExternalVersion,
  Page,
} from "@fathom/core";

/**
 * SeedDMS REST API adapter (reference implementation).
 * Routes used (verified for 5.x, same in 6.x restapi):
 *   POST /login (form: user, pass) → mydms_session cookie
 *   GET  /folder/{id}/children   GET /folder/{id}/path
 *   GET  /document/{id}          GET /document/{id}/versions
 *   GET  /document/{id}/content  GET /document/{id}/version/{v}
 * SeedDMS has no outbound webhooks, so getChanges() polls allowlisted folders and diffs a snapshot.
 * API-key auth: header name/value are configurable — confirm against your instance's restapi/swagger.yaml.
 */
export interface SeedDmsConfig {
  id: string;
  name?: string;
  /** e.g. https://nas.local/seeddms/restapi/index.php */
  baseUrl: string;
  auth:
    { mode: "session"; user: string; password: string } | { mode: "apikey"; header: string; value: string };
  /** Only these folders (and their sub-folders) are visible. Default: ["1"] (SeedDMS root folder id is usually 1). */
  rootFolderIds?: string[];
  /** Deep link base for the SeedDMS UI; default derived from baseUrl. */
  uiBaseUrl?: string;
  fetch?: typeof fetch;
  maxFolderDepth?: number;
}

interface SeedResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

type SeedItem = Record<string, unknown> & { id: number | string; name: string; type?: string };

const STATUS: Record<string, string> = {
  "2": "released",
  "0": "in review",
  "1": "awaiting approval",
  "-1": "rejected",
  "-2": "obsolete",
  "-3": "expired",
  "3": "in workflow",
};

const toIso = (v: unknown): string | undefined => {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v === "number") return new Date(v * 1000).toISOString();
  const s = String(v);
  if (/^\d+$/.test(s)) return new Date(Number(s) * 1000).toISOString();
  const d = new Date(s.includes("T") ? s : s.replace(" ", "T") + "Z");
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};

export class SeedDmsConnector implements DocumentSourceConnector {
  readonly kind = "seeddms";
  readonly id: string;
  readonly name: string;
  private cookie: string | null = null;
  private f: typeof fetch;
  private snapshot: Map<string, string> | null = null;
  private allowed = new Set<string>();
  private allowedDocs = new Set<string>();

  constructor(private readonly c: SeedDmsConfig) {
    this.id = c.id;
    this.name = c.name ?? "SeedDMS";
    this.f = c.fetch ?? ((...a) => fetch(...a));
  }

  private get roots() {
    return this.c.rootFolderIds?.length ? this.c.rootFolderIds : ["1"];
  }

  private url(path: string) {
    return this.c.baseUrl.replace(/\/$/, "") + path;
  }

  private async login(): Promise<void> {
    if (this.c.auth.mode !== "session") return;
    const body = new URLSearchParams({ user: this.c.auth.user, pass: this.c.auth.password });
    const res = await this.f(this.url("/login"), {
      method: "POST",
      body,
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    const json = (await res.json().catch(() => null)) as SeedResponse<unknown> | null;
    const set = res.headers.get("set-cookie") ?? "";
    const m = /mydms_session=([^;]+)/.exec(set);
    if (!res.ok || !json?.success || !m)
      throw new Error(`SeedDMS login failed: ${json?.message ?? res.status}`);
    this.cookie = `mydms_session=${m[1]}`;
  }

  private async raw(path: string, retry = true): Promise<Response> {
    if (this.c.auth.mode === "session" && !this.cookie) await this.login();
    const headers: Record<string, string> = {};
    if (this.c.auth.mode === "session" && this.cookie) headers.cookie = this.cookie;
    if (this.c.auth.mode === "apikey") headers[this.c.auth.header] = this.c.auth.value;
    const res = await this.f(this.url(path), { headers });
    if ((res.status === 401 || res.status === 403) && retry && this.c.auth.mode === "session") {
      this.cookie = null;
      return this.raw(path, false);
    }
    if (!res.ok) throw new Error(`SeedDMS GET ${path} failed: ${res.status}`);
    return res;
  }

  private async get<T>(path: string): Promise<T> {
    const res = await this.raw(path);
    const json = (await res.json()) as SeedResponse<T>;
    if (!json.success) throw new Error(`SeedDMS ${path}: ${json.message ?? "error"}`);
    return json.data;
  }

  private uiBase() {
    return this.c.uiBaseUrl ?? this.c.baseUrl.replace(/\/restapi(\/index\.php)?\/?$/, "");
  }

  private mapDoc(d: SeedItem): ExternalDocument {
    const status = d.status !== undefined ? (STATUS[String(d.status)] ?? String(d.status)) : undefined;
    return {
      kind: "document",
      externalId: String(d.id),
      name: String(d.name),
      mimeType: (d.mimetype as string) ?? undefined,
      sizeBytes: d.size !== undefined ? Number(d.size) : undefined,
      latestVersionId: d.version !== undefined ? String(d.version) : undefined,
      createdAt: toIso(d.date),
      modifiedAt: toIso(d.version_date ?? d.date),
      owner: (d.owner as string) ?? (d.ownerid !== undefined ? String(d.ownerid) : undefined),
      keywords:
        typeof d.keywords === "string" && d.keywords ? d.keywords.split(/[\s,]+/).filter(Boolean) : undefined,
      status,
      webUrl: `${this.uiBase()}/out/out.ViewDocument.php?documentid=${d.id}`,
    };
  }

  private mapFolder(f: SeedItem, parentId: string | null): ExternalFolder {
    return { kind: "folder", externalId: String(f.id), name: String(f.name), parentId };
  }

  async capabilities(): Promise<ConnectorCapability[]> {
    return ["browse", "versions", "content", "changes"];
  }

  async testConnection() {
    try {
      await this.get<SeedItem[]>(`/folder/${this.roots[0]}/children`);
      return { ok: true, message: `Connected to ${this.uiBase()}` };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  }

  /** Folder access check: only allowlisted roots and folders discovered beneath them. */
  private async assertFolderAllowed(id: string) {
    if (this.roots.includes(id) || this.allowed.has(id)) return;
    const path = await this.get<SeedItem[]>(`/folder/${id}/path`).catch(() => [] as SeedItem[]);
    if (path.some((p) => this.roots.includes(String(p.id)))) {
      this.allowed.add(id);
      return;
    }
    throw new Error(`Folder ${id} is outside the allowlisted folders`);
  }

  async listChildren(folderId: string | null): Promise<Page<ExternalFolder | ExternalDocument>> {
    if (folderId === null) {
      // virtual root = allowlisted folders
      if (this.roots.length === 1) return this.listChildren(this.roots[0]!);
      return {
        items: this.roots.map((r) => ({
          kind: "folder" as const,
          externalId: r,
          name: `Folder ${r}`,
          parentId: null,
        })),
      };
    }
    await this.assertFolderAllowed(folderId);
    const items = await this.get<SeedItem[]>(`/folder/${folderId}/children`);
    return {
      items: items.map((i) => {
        if (i.type === "folder") {
          this.allowed.add(String(i.id));
          return this.mapFolder(i, folderId);
        }
        this.allowedDocs.add(String(i.id));
        return this.mapDoc(i);
      }),
    };
  }

  /** Documents are only served when they live beneath an allowlisted folder (checked by a folder scan). */
  private async assertDocAllowed(id: string) {
    if (this.allowedDocs.has(id)) return;
    await this.scan();
    if (!this.allowedDocs.has(id)) throw new Error(`Document ${id} is outside the allowlisted folders`);
  }

  async getDocument(externalId: string): Promise<ExternalDocument> {
    await this.assertDocAllowed(externalId);
    return this.mapDoc(await this.get<SeedItem>(`/document/${encodeURIComponent(externalId)}`));
  }

  async listVersions(externalId: string): Promise<ExternalVersion[]> {
    await this.assertDocAllowed(externalId);
    const vs = await this.get<SeedItem[]>(`/document/${encodeURIComponent(externalId)}/versions`);
    return vs.map((v) => ({
      versionId: String(v.version),
      label: `v${String(v.version)}`,
      createdAt: toIso(v.date),
      mimeType: (v.mimetype as string) ?? undefined,
      sizeBytes: v.size !== undefined ? Number(v.size) : undefined,
      comment: (v.comment as string) || undefined,
      fileName: (v.origfilename as string) ?? undefined,
      status: v.status !== undefined ? (STATUS[String(v.status)] ?? String(v.status)) : undefined,
    }));
  }

  async getContent(ref: ExternalItemRef): Promise<ContentResult> {
    await this.assertDocAllowed(ref.externalId);
    const path =
      !ref.versionId || ref.versionId === "latest"
        ? `/document/${encodeURIComponent(ref.externalId)}/content`
        : `/document/${encodeURIComponent(ref.externalId)}/version/${encodeURIComponent(ref.versionId)}`;
    const res = await this.raw(path);
    const cd = res.headers.get("content-disposition") ?? "";
    const fileName = decodeURIComponent(
      /filename\*=UTF-8''([^;]+)/.exec(cd)?.[1] ??
        /filename="?([^";]+)"?/.exec(cd)?.[1] ??
        `document-${ref.externalId}`,
    );
    return {
      stream: res.body!,
      mimeType: res.headers.get("content-type") ?? "application/octet-stream",
      fileName,
      sizeBytes: Number(res.headers.get("content-length")) || undefined,
    };
  }

  /** Walk allowlisted folders and return id → "version|date" for every document. */
  private async scan(): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const max = this.c.maxFolderDepth ?? 6;
    const walk = async (id: string, depth: number) => {
      const items = await this.get<SeedItem[]>(`/folder/${id}/children`);
      for (const i of items) {
        if (i.type === "folder") {
          this.allowed.add(String(i.id));
          if (depth < max) await walk(String(i.id), depth + 1);
        } else {
          this.allowedDocs.add(String(i.id));
          out.set(String(i.id), `${String(i.version ?? "")}|${String(i.version_date ?? i.date ?? "")}`);
        }
      }
    };
    for (const r of this.roots) await walk(r, 0);
    return out;
  }

  async getChanges(cursor?: string): Promise<{ events: ChangeEvent[]; nextCursor: string }> {
    const now = await this.scan();
    const at = new Date().toISOString();
    const events: ChangeEvent[] = [];
    const prev = cursor && this.snapshot ? this.snapshot : cursor ? decodeSnapshot(cursor) : null;
    if (prev) {
      for (const [id, sig] of now) {
        const old = prev.get(id);
        if (old === undefined)
          events.push({ type: "created", externalId: id, versionId: sig.split("|")[0], at });
        else if (old !== sig) {
          const [ov] = old.split("|");
          const [nv] = sig.split("|");
          events.push({ type: ov !== nv ? "version_added" : "updated", externalId: id, versionId: nv, at });
        }
      }
      for (const id of prev.keys()) if (!now.has(id)) events.push({ type: "deleted", externalId: id, at });
    } else
      for (const [id, sig] of now)
        events.push({ type: "created", externalId: id, versionId: sig.split("|")[0], at });
    this.snapshot = now;
    return { events, nextCursor: encodeSnapshot(now) };
  }
}

/** Cursor = compact base64 snapshot so polling state survives gateway restarts when persisted by the caller. */
function encodeSnapshot(m: Map<string, string>): string {
  return Buffer.from(JSON.stringify([...m.entries()])).toString("base64url");
}
function decodeSnapshot(c: string): Map<string, string> | null {
  try {
    return new Map(JSON.parse(Buffer.from(c, "base64url").toString("utf8")) as [string, string][]);
  } catch {
    return null;
  }
}

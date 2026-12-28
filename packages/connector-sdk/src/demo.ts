import type {
  ChangeEvent,
  ConnectorCapability,
  DocumentSourceConnector,
  ExternalDocument,
  ExternalFolder,
  ExternalItemRef,
  ExternalVersion,
} from "@fathom/core";

/** A bundled, read-only "QMS" with sample PDF/DOCX/XLSX/PNG files, used by the Pages demo and tests. */
export interface DemoFile {
  id: string;
  name: string;
  folder: string;
  mimeType: string;
  status: string;
  owner: string;
  keywords?: string[];
  versions: { versionId: string; file: string; createdAt: string; comment?: string }[];
}

export const DEMO_FOLDERS: ExternalFolder[] = [
  { kind: "folder", externalId: "f-qm", name: "01 Quality manual", parentId: null },
  { kind: "folder", externalId: "f-sop", name: "02 Procedures (SOP)", parentId: null },
  { kind: "folder", externalId: "f-rec", name: "03 Records", parentId: null },
];

const MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  png: "image/png",
};

export const DEMO_FILES: DemoFile[] = [
  {
    id: "101",
    name: "QM-001 Quality Manual",
    folder: "f-qm",
    mimeType: MIME.pdf,
    status: "released",
    owner: "Quality",
    versions: [
      { versionId: "1", file: "quality-manual-v1.pdf", createdAt: "2025-02-01T09:00:00.000Z" },
      {
        versionId: "2",
        file: "quality-manual-v2.pdf",
        createdAt: "2026-03-15T09:00:00.000Z",
        comment: "Added ISMS interfaces",
      },
    ],
  },
  {
    id: "201",
    name: "SOP-004 Document Control",
    folder: "f-sop",
    mimeType: MIME.docx,
    status: "released",
    owner: "Quality",
    keywords: ["7.5", "4.2.4"],
    versions: [
      { versionId: "3", file: "sop-document-control-v3.docx", createdAt: "2025-11-20T09:00:00.000Z" },
    ],
  },
  {
    id: "202",
    name: "SOP-011 Corrective and Preventive Action",
    folder: "f-sop",
    mimeType: MIME.docx,
    status: "released",
    owner: "Quality",
    keywords: ["CAPA", "10.2"],
    versions: [{ versionId: "1", file: "sop-capa-v1.docx", createdAt: "2025-06-10T09:00:00.000Z" }],
  },
  {
    id: "203",
    name: "SOP-015 Internal Audit",
    folder: "f-sop",
    mimeType: MIME.pdf,
    status: "in review",
    owner: "Quality",
    versions: [{ versionId: "1", file: "sop-internal-audit-v1.pdf", createdAt: "2026-01-12T09:00:00.000Z" }],
  },
  {
    id: "301",
    name: "REC Training Matrix 2026",
    folder: "f-rec",
    mimeType: MIME.xlsx,
    status: "released",
    owner: "HR",
    versions: [{ versionId: "1", file: "training-matrix-v1.xlsx", createdAt: "2026-01-05T09:00:00.000Z" }],
  },
  {
    id: "302",
    name: "REC Management Review Minutes 2026",
    folder: "f-rec",
    mimeType: MIME.pdf,
    status: "released",
    owner: "CEO",
    versions: [{ versionId: "1", file: "management-review-2026.pdf", createdAt: "2026-04-28T09:00:00.000Z" }],
  },
  {
    id: "303",
    name: "REC Network Diagram",
    folder: "f-rec",
    mimeType: MIME.png,
    status: "released",
    owner: "IT",
    versions: [{ versionId: "1", file: "network-diagram-v1.png", createdAt: "2026-02-02T09:00:00.000Z" }],
  },
];

export class DemoConnector implements DocumentSourceConnector {
  readonly kind = "demo";
  readonly name: string;
  constructor(
    readonly id: string,
    private readonly fetchFile: (file: string) => Promise<Blob>,
    private readonly files: DemoFile[] = DEMO_FILES,
    name = "Demo QMS (bundled sample files)",
  ) {
    this.name = name;
  }
  async capabilities(): Promise<ConnectorCapability[]> {
    return ["browse", "search", "versions", "content", "changes"];
  }
  async testConnection() {
    return { ok: true, message: "Bundled demo files", serverVersion: "demo-1" };
  }
  private doc(f: DemoFile): ExternalDocument {
    const latest = f.versions[f.versions.length - 1]!;
    return {
      kind: "document",
      externalId: f.id,
      name: f.name,
      mimeType: f.mimeType,
      latestVersionId: latest.versionId,
      createdAt: f.versions[0]!.createdAt,
      modifiedAt: latest.createdAt,
      owner: f.owner,
      keywords: f.keywords,
      status: f.status,
      webUrl: undefined,
    };
  }
  async listChildren(folderId: string | null) {
    if (!folderId) return { items: DEMO_FOLDERS };
    return { items: this.files.filter((f) => f.folder === folderId).map((f) => this.doc(f)) };
  }
  async search(q: string) {
    const n = q.toLowerCase();
    return {
      items: this.files
        .filter(
          (f) => f.name.toLowerCase().includes(n) || f.keywords?.some((k) => k.toLowerCase().includes(n)),
        )
        .map((f) => this.doc(f)),
    };
  }
  private find(id: string) {
    const f = this.files.find((x) => x.id === id);
    if (!f) throw new Error(`Demo document ${id} not found`);
    return f;
  }
  async getDocument(id: string) {
    return this.doc(this.find(id));
  }
  async listVersions(id: string): Promise<ExternalVersion[]> {
    const f = this.find(id);
    return f.versions.map((v) => ({
      versionId: v.versionId,
      label: `v${v.versionId}`,
      createdAt: v.createdAt,
      mimeType: f.mimeType,
      comment: v.comment,
      fileName: v.file,
      status: f.status,
    }));
  }
  async getContent(ref: ExternalItemRef) {
    const f = this.find(ref.externalId);
    const v =
      !ref.versionId || ref.versionId === "latest"
        ? f.versions[f.versions.length - 1]!
        : f.versions.find((x) => x.versionId === ref.versionId);
    if (!v) throw new Error(`Version ${ref.versionId} not found`);
    const blob = await this.fetchFile(v.file);
    return { stream: blob.stream(), mimeType: f.mimeType, fileName: v.file, sizeBytes: blob.size };
  }
  async getChanges(cursor?: string): Promise<{ events: ChangeEvent[]; nextCursor: string }> {
    const since = cursor ?? "";
    const events: ChangeEvent[] = [];
    for (const f of this.files)
      for (const v of f.versions)
        if (v.createdAt > since)
          events.push({ type: "version_added", externalId: f.id, versionId: v.versionId, at: v.createdAt });
    events.sort((a, b) => a.at.localeCompare(b.at));
    return { events, nextCursor: events.at(-1)?.at ?? since };
  }
}

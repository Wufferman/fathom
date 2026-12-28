/** Connector contract for external document sources (QMS/DMS). Re-exported by @fathom/connector-sdk. */
export type ConnectorCapability =
  "browse" | "search" | "versions" | "content" | "thumbnail" | "rendition_pdf" | "changes" | "write";

export interface ExternalItemRef {
  connectorId: string;
  externalId: string;
  versionId?: string | "latest";
}

export interface ExternalFolder {
  kind: "folder";
  externalId: string;
  name: string;
  path?: string[];
  parentId?: string | null;
}

export interface ExternalDocument {
  kind: "document";
  externalId: string;
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  latestVersionId?: string;
  createdAt?: string;
  modifiedAt?: string;
  owner?: string;
  keywords?: string[];
  status?: string;
  attributes?: Record<string, string | number | boolean | null>;
  webUrl?: string;
}

export interface ExternalVersion {
  versionId: string;
  label?: string;
  createdAt?: string;
  createdBy?: string;
  mimeType?: string;
  sizeBytes?: number;
  checksum?: string;
  status?: string;
  comment?: string;
  fileName?: string;
}

export interface ChangeEvent {
  type: "created" | "updated" | "deleted" | "version_added";
  externalId: string;
  versionId?: string;
  at: string;
}

export interface Page<T> {
  items: T[];
  nextCursor?: string;
}

export interface ContentResult {
  stream: ReadableStream<Uint8Array>;
  mimeType: string;
  fileName: string;
  sizeBytes?: number;
}

export interface DocumentSourceConnector {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  capabilities(): Promise<ConnectorCapability[]>;
  testConnection(): Promise<{ ok: boolean; message?: string; serverVersion?: string }>;
  listChildren(folderId: string | null, cursor?: string): Promise<Page<ExternalFolder | ExternalDocument>>;
  search?(query: string, cursor?: string): Promise<Page<ExternalDocument>>;
  getDocument(externalId: string): Promise<ExternalDocument>;
  listVersions?(externalId: string): Promise<ExternalVersion[]>;
  getContent(ref: ExternalItemRef): Promise<ContentResult>;
  getThumbnail?(
    ref: ExternalItemRef,
    size: "s" | "m" | "l",
  ): Promise<{ stream: ReadableStream<Uint8Array>; mimeType: string }>;
  getRenditionPdf?(ref: ExternalItemRef): Promise<ContentResult>;
  getChanges?(sinceCursor?: string): Promise<{ events: ChangeEvent[]; nextCursor: string }>;
}

/** Runtime-provided set of connectors (server: HttpProxyConnector to the gateway; demo: bundled sample files). */
export interface ConnectorHub {
  list(): DocumentSourceConnector[];
  get(id: string): DocumentSourceConnector | undefined;
}

export class StaticConnectorHub implements ConnectorHub {
  private map = new Map<string, DocumentSourceConnector>();
  constructor(connectors: DocumentSourceConnector[] = []) {
    for (const c of connectors) this.map.set(c.id, c);
  }
  add(c: DocumentSourceConnector) {
    this.map.set(c.id, c);
  }
  list() {
    return [...this.map.values()];
  }
  get(id: string) {
    return this.map.get(id);
  }
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
}

import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import type { Store } from "./store.js";
import { canonicalJson, newId, nowIso } from "./util.js";

export const GENESIS_HASH = "0".repeat(64);

export interface AuditEntry {
  [k: string]: unknown;
  id: string;
  seq: number;
  at: string;
  actor: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  diff: unknown;
  prev_hash: string;
  hash: string;
}

export function sha256Hex(input: string): string {
  return bytesToHex(sha256(utf8ToBytes(input)));
}

export function hashEntry(e: Omit<AuditEntry, "hash" | "id">): string {
  return sha256Hex(
    canonicalJson({
      seq: e.seq,
      at: e.at,
      actor: e.actor,
      action: e.action,
      entity_type: e.entity_type,
      entity_id: e.entity_id,
      diff: e.diff ?? null,
      prev_hash: e.prev_hash,
    }),
  );
}

/** Append-only, hash-chained audit log. Callers must be inside a transaction for strict sequencing. */
export async function appendAudit(
  store: Store,
  entry: {
    actor: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    diff?: unknown;
  },
): Promise<AuditEntry> {
  const repo = store.table<AuditEntry>("audit_log");
  const [last] = await repo.list({}, { orderBy: [{ column: "seq", direction: "desc" }], limit: 1 });
  const base = {
    seq: (last?.seq ?? 0) + 1,
    at: nowIso(),
    actor: entry.actor,
    action: entry.action,
    entity_type: entry.entityType,
    entity_id: entry.entityId ?? null,
    diff: entry.diff ?? null,
    prev_hash: last?.hash ?? GENESIS_HASH,
  };
  const row: AuditEntry = { id: newId(), ...base, hash: hashEntry(base) };
  await repo.insert(row);
  return row;
}

export interface AuditVerification {
  ok: boolean;
  entries: number;
  firstBrokenSeq?: number;
  reason?: string;
}

export async function verifyAuditChain(store: Store): Promise<AuditVerification> {
  const rows = await store
    .table<AuditEntry>("audit_log")
    .list({}, { orderBy: [{ column: "seq", direction: "asc" }] });
  let prev = GENESIS_HASH;
  let expectedSeq = 1;
  for (const r of rows) {
    if (r.seq !== expectedSeq)
      return { ok: false, entries: rows.length, firstBrokenSeq: r.seq, reason: "gap in sequence" };
    if (r.prev_hash !== prev)
      return { ok: false, entries: rows.length, firstBrokenSeq: r.seq, reason: "prev_hash mismatch" };
    const { hash, id: _id, ...rest } = r;
    if (hashEntry(rest) !== hash)
      return { ok: false, entries: rows.length, firstBrokenSeq: r.seq, reason: "content hash mismatch" };
    prev = hash;
    expectedSeq++;
  }
  return { ok: true, entries: rows.length };
}

/** Shallow diff for audit entries. */
export function diffObjects(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown>,
): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  const ignore = new Set(["updated_at", "updated_by", "created_at", "created_by", "password_hash"]);
  for (const k of Object.keys(after)) {
    if (ignore.has(k)) continue;
    const a = before?.[k];
    const b = after[k];
    if (canonicalJson(a) !== canonicalJson(b)) out[k] = { from: a ?? null, to: b ?? null };
  }
  return out;
}

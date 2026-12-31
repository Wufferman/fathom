let lastMs = 0;
let counter = 0;

/**
 * A new UUID, version 7: it starts with the time, so ids sort in the order they were made. Within a millisecond a
 * counter keeps that order; the rest is random.
 */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const now = Date.now();
  if (now > lastMs) {
    lastMs = now;
    counter = ((bytes[6]! << 8) | bytes[7]!) & 0x7ff;
  } else if (++counter > 0xfff) {
    // More than the counter holds, or a clock that went back: borrow the next millisecond.
    lastMs++;
    counter = 0;
  }
  let hex = lastMs.toString(16).padStart(12, "0") + (0x7000 | counter).toString(16);
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  for (let i = 8; i < 16; i++) hex += bytes[i]!.toString(16).padStart(2, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export const nowIso = (): string => new Date().toISOString();

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = (what: string) => new AppError("not_found", `${what} not found`, 404);
export const forbidden = (perm: string) => new AppError("forbidden", `Missing permission: ${perm}`, 403);

export function addMonths(iso: string, months: number): string {
  const d = new Date(iso);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString();
}

/** Deterministic, key-sorted JSON used for hashing. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(",")}}`;
}

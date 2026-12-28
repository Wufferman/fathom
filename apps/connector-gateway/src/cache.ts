import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Metadata cache (TTL) + immutable content cache on disk (LRU by mtime, bounded size). */
export class TtlCache {
  private m = new Map<string, { at: number; v: unknown }>();
  constructor(private readonly ttlMs: number) {}
  async wrap<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const hit = this.m.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.v as T;
    const v = await fn();
    this.m.set(key, { at: Date.now(), v });
    if (this.m.size > 5000) this.m.delete(this.m.keys().next().value!);
    return v;
  }
  clear() {
    this.m.clear();
  }
}

export class DiskContentCache {
  constructor(
    private readonly dir: string,
    private readonly maxBytes: number,
  ) {}
  private key(parts: string[]) {
    return createHash("sha256").update(parts.join("\u0000")).digest("hex");
  }
  async get(parts: string[]): Promise<{ data: Buffer; meta: { mimeType: string; fileName: string } } | null> {
    const k = this.key(parts);
    try {
      const [data, meta] = await Promise.all([
        readFile(join(this.dir, `${k}.bin`)),
        readFile(join(this.dir, `${k}.json`), "utf8"),
      ]);
      return { data, meta: JSON.parse(meta) as { mimeType: string; fileName: string } };
    } catch {
      return null;
    }
  }
  async put(parts: string[], data: Buffer, meta: { mimeType: string; fileName: string }) {
    await mkdir(this.dir, { recursive: true });
    const k = this.key(parts);
    await writeFile(join(this.dir, `${k}.bin`), data);
    await writeFile(join(this.dir, `${k}.json`), JSON.stringify(meta));
    await this.evict();
  }
  private async evict() {
    const files = await readdir(this.dir).catch(() => [] as string[]);
    const bins = await Promise.all(
      files.filter((f) => f.endsWith(".bin")).map(async (f) => ({ f, s: await stat(join(this.dir, f)) })),
    );
    let total = bins.reduce((a, b) => a + b.s.size, 0);
    for (const b of bins.sort((a, c) => a.s.mtimeMs - c.s.mtimeMs)) {
      if (total <= this.maxBytes) break;
      await rm(join(this.dir, b.f), { force: true });
      await rm(join(this.dir, b.f.replace(/\.bin$/, ".json")), { force: true });
      total -= b.s.size;
    }
  }
}

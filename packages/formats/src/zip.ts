/** Reads and writes zip files with the compression browsers and Node have built in. */

/** Unpacked, a file may be this big in all: a small zip can hold a very large one ("zip bomb"). */
const MAX_BYTES = 256 * 1024 * 1024;

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function pump(
  data: Uint8Array,
  through: CompressionStream | DecompressionStream,
  max = Infinity,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([data as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(through as ReadableWritablePair<Uint8Array, Uint8Array<ArrayBuffer>>)
    .getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error("The file is too large when unpacked");
    }
    parts.push(r.value as Uint8Array<ArrayBuffer>);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** The files in a zip, each unpacked when asked for. */
export function readZip(buffer: ArrayBuffer, maxBytes = MAX_BYTES) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const broken = () => new Error("This is not a readable zip file (.xlsx is one)");
  // The list of files is at the end, before a comment of at most 64 kB.
  let end = buffer.byteLength - 22;
  const first = Math.max(0, end - 0xffff);
  while (end >= first && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < first) throw broken();
  const entries = new Map<string, { method: number; packed: number; at: number }>();
  let left = maxBytes;
  try {
    let at = view.getUint32(end + 16, true);
    for (let i = view.getUint16(end + 10, true); i > 0; i--) {
      if (view.getUint32(at, true) !== 0x02014b50) throw broken();
      const [name, extra, comment] = [28, 30, 32].map((o) => view.getUint16(at + o, true)) as [
        number,
        number,
        number,
      ];
      entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)), {
        method: view.getUint16(at + 10, true),
        packed: view.getUint32(at + 20, true),
        at: view.getUint32(at + 42, true),
      });
      at += 46 + name + extra + comment;
    }
  } catch {
    throw broken();
  }
  return {
    /** A file's text, or null when the zip has no such file. */
    async text(name: string): Promise<string | null> {
      const e = entries.get(name);
      if (!e) return null;
      if (e.at + 30 > buffer.byteLength || view.getUint32(e.at, true) !== 0x04034b50) throw broken();
      const start = e.at + 30 + view.getUint16(e.at + 26, true) + view.getUint16(e.at + 28, true);
      const packed = bytes.subarray(start, start + e.packed);
      if (packed.length !== e.packed || (e.method !== 0 && e.method !== 8)) throw broken();
      const data = e.method ? await pump(packed, new DecompressionStream("deflate-raw"), left) : packed;
      left -= data.length;
      return new TextDecoder().decode(data);
    },
  };
}

/** Makes a zip of texts. The same texts give the same zip: the files carry no time. */
export async function writeZip(files: Record<string, string>): Promise<Uint8Array<ArrayBuffer>> {
  const local: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = new TextEncoder().encode(text);
    const packed = await pump(data, new CompressionStream("deflate-raw"));
    const path = new TextEncoder().encode(name);
    const head = (signature: number, middle: number, size: number) => {
      const b = new Uint8Array(size + path.length);
      const v = new DataView(b.buffer);
      v.setUint32(0, signature, true);
      const o = middle ? 6 : 4;
      if (middle) v.setUint16(4, 20, true);
      v.setUint16(o, 20, true);
      v.setUint16(o + 2, 0x0800, true); // names are UTF-8
      v.setUint16(o + 4, 8, true);
      v.setUint16(o + 8, 0x21, true); // 1 January 1980, the first day there is
      v.setUint32(o + 10, crc32(data), true);
      v.setUint32(o + 14, packed.length, true);
      v.setUint32(o + 18, data.length, true);
      v.setUint16(o + 22, path.length, true);
      if (middle) v.setUint32(42, at, true);
      b.set(path, size);
      return b;
    };
    const h = head(0x04034b50, 0, 30);
    local.push(h, packed);
    central.push(head(0x02014b50, 1, 46));
    at += h.length + packed.length;
  }
  const size = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, central.length, true);
  v.setUint16(10, central.length, true);
  v.setUint32(12, size, true);
  v.setUint32(16, at, true);
  return new Uint8Array(await new Blob([...local, ...central, end]).arrayBuffer());
}

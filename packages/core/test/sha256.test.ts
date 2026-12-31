import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { newId } from "../src/util.js";
import { sha256Hex } from "../src/sha256.js";

describe("sha256Hex", () => {
  it("is SHA-256, for every length around a block and any text", () => {
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const text = "Fathom æøå 🔥 ".repeat(40);
    for (let n = 0; n <= 300; n++) {
      const s = text.slice(0, n);
      expect(sha256Hex(s), String(n)).toBe(createHash("sha256").update(s).digest("hex"));
    }
    const long = "0123456789".repeat(50_000);
    expect(sha256Hex(long)).toBe(createHash("sha256").update(long).digest("hex"));
  });
});

describe("newId", () => {
  it("makes different UUIDs (version 7) that sort in the order they were made", () => {
    const ids = Array.from({ length: 20_000 }, () => newId());
    expect(
      ids.every((id) => /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)),
    ).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
    const at = parseInt(ids[0]!.replace("-", "").slice(0, 12), 16);
    expect(Math.abs(at - Date.now())).toBeLessThan(60_000);
  });
});

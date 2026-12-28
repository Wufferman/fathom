import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  hashRecoveryCode,
  hotp,
  newRecoveryCodes,
  newTotpSecret,
  otpauthUri,
  totpAt,
  totpStep,
  verifyTotp,
} from "../src/totp.js";

const RFC_SECRET = base32Encode(new TextEncoder().encode("12345678901234567890"));

describe("TOTP", () => {
  it("matches the RFC 4226 HOTP test vectors", async () => {
    const key = new TextEncoder().encode("12345678901234567890");
    const expected = [
      "755224",
      "287082",
      "359152",
      "969429",
      "338314",
      "254676",
      "287922",
      "162583",
      "399871",
      "520489",
    ];
    for (let i = 0; i < expected.length; i++) expect(await hotp(key, i)).toBe(expected[i]);
  });

  it("matches the RFC 6238 SHA-1 vectors (8 digits)", async () => {
    const cases: [number, string][] = [
      [59, "94287082"],
      [1111111109, "07081804"],
      [1234567890, "89005924"],
      [20000000000, "65353130"],
    ];
    for (const [t, code] of cases)
      expect(await hotp(base32Decode(RFC_SECRET), Math.floor(t / 30), 8)).toBe(code);
  });

  it("round-trips base32", () => {
    const b = new Uint8Array([0, 1, 2, 250, 255, 7, 9]);
    expect([...base32Decode(base32Encode(b))]).toEqual([...b]);
    expect(newTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });

  it("accepts ±1 step of drift, rejects replays and wrong codes", async () => {
    const secret = newTotpSecret();
    const now = Date.UTC(2026, 0, 1, 12, 0, 10);
    const step = totpStep(now);
    expect(await verifyTotp(secret, await totpAt(secret, step), { timeMs: now })).toBe(step);
    expect(await verifyTotp(secret, await totpAt(secret, step - 1), { timeMs: now })).toBe(step - 1);
    expect(await verifyTotp(secret, await totpAt(secret, step + 2), { timeMs: now })).toBeNull();
    expect(await verifyTotp(secret, await totpAt(secret, step), { timeMs: now, afterStep: step })).toBeNull();
    expect(await verifyTotp(secret, "12345", { timeMs: now })).toBeNull();
    expect(await verifyTotp(secret, "abcdef", { timeMs: now })).toBeNull();
  });

  it("builds an otpauth URI and unique, normalised recovery codes", () => {
    expect(otpauthUri("ABC", "a@b.dk", "Fathom")).toBe(
      "otpauth://totp/Fathom%3Aa%40b.dk?secret=ABC&issuer=Fathom&algorithm=SHA1&digits=6&period=30",
    );
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect(hashRecoveryCode(codes[0]!.toUpperCase().replace(/-/g, " "))).toBe(hashRecoveryCode(codes[0]!));
  });
});

/**
 * TOTP (RFC 6238) on top of HOTP (RFC 4226) with HMAC-SHA1, 6 digits, 30 s steps: the parameters every
 * authenticator app supports. Uses Web Crypto, so it runs on Node 22 and in the browser.
 */
import { sha256Hex } from "./audit.js";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Uint8Array {
  const clean = s.toUpperCase().replace(/[\s=-]/g, "");
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("Invalid base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export const TOTP_STEP_SECONDS = 30;

export async function hotp(secret: Uint8Array, counter: number, digits = 6): Promise<string> {
  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) {
    msg[i] = c & 0xff;
    c = Math.floor(c / 256);
  }
  const key = await crypto.subtle.importKey(
    "raw",
    secret as Uint8Array<ArrayBuffer>,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg));
  const off = mac[mac.length - 1]! & 0x0f;
  const bin = ((mac[off]! & 0x7f) << 24) | (mac[off + 1]! << 16) | (mac[off + 2]! << 8) | mac[off + 3]!;
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export const totpStep = (timeMs = Date.now()) => Math.floor(timeMs / 1000 / TOTP_STEP_SECONDS);

export async function totpAt(secretB32: string, step: number, digits = 6): Promise<string> {
  return hotp(base32Decode(secretB32), step, digits);
}

/**
 * Verifies a code within ±window steps (clock drift). Returns the matched step so callers can reject replays
 * (a step at or below the last accepted one), or null.
 */
export async function verifyTotp(
  secretB32: string,
  code: string,
  opts: { timeMs?: number; window?: number; afterStep?: number | null } = {},
): Promise<number | null> {
  const c = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const now = totpStep(opts.timeMs);
  const w = opts.window ?? 1;
  let match: number | null = null;
  // Check every candidate (no early exit) so timing does not reveal which step matched.
  for (let s = now - w; s <= now + w; s++) {
    const expected = await totpAt(secretB32, s);
    if (constantTimeEqual(expected, c) && (opts.afterStep == null || s > opts.afterStep)) match = s;
  }
  return match;
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function newTotpSecret(): string {
  const b = new Uint8Array(20); // 160 bits, as recommended by RFC 4226
  crypto.getRandomValues(b);
  return base32Encode(b);
}

export function otpauthUri(secretB32: string, account: string, issuer: string): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${TOTP_STEP_SECONDS}`;
}

/** Ten single-use recovery codes like "k7p2-9xqd-m4tf"; only their SHA-256 hashes are stored. */
export function newRecoveryCodes(n = 10): string[] {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const codes: string[] = [];
  const limit = 256 - (256 % alphabet.length); // rejection sampling: no modulo bias
  for (let i = 0; i < n; i++) {
    let s = "";
    while (s.length < 12) {
      const b = new Uint8Array(16);
      crypto.getRandomValues(b);
      for (const x of b) if (x < limit && s.length < 12) s += alphabet[x % alphabet.length];
    }
    codes.push(`${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`);
  }
  return codes;
}

export const normaliseRecoveryCode = (c: string) => c.toLowerCase().replace(/[^a-z0-9]/g, "");
export const hashRecoveryCode = (c: string) => sha256Hex(`fathom-recovery:${normaliseRecoveryCode(c)}`);

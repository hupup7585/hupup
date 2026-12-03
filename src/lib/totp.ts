import crypto from "node:crypto";

/**
 * Decided item A35 alternative (Off): sign-in codes from an authenticator app (Google Authenticator, Microsoft
 * Authenticator, Authy and the like). The standard time-based codes (RFC 6238: SHA-1, 6 digits, 30 seconds), written
 * here with Node's own crypto, so nothing is bought or added.
 */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const STEP_SECONDS = 30;

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("Not a base32 key.");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new random key (160 bits), base32 as the apps expect it. */
export const newTotpKey = () => base32Encode(crypto.randomBytes(20));

export const stepAt = (ms: number) => Math.floor(ms / 1000 / STEP_SECONDS);

/** The 6-digit code for one 30-second step. */
export function totpCode(key: string, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", base32Decode(key)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}

/**
 * The step a typed code belongs to (this step, or one step either side for a phone clock that is a little off), or
 * null. A step at or before `lastStep` (a code already used) is never accepted again.
 */
export function totpMatch(key: string, code: string, nowMs: number, lastStep = -1): number | null {
  const c = String(code ?? "").replace(/\D/g, "");
  if (c.length !== 6) return null;
  const now = stepAt(nowMs);
  for (const s of [now, now - 1, now + 1]) {
    if (s <= lastStep) continue;
    const want = totpCode(key, s);
    if (crypto.timingSafeEqual(Buffer.from(want), Buffer.from(c))) return s;
  }
  return null;
}

/** The link an authenticator app reads (typed in by hand or from a QR code). */
export function otpauthUri(key: string, account: string, issuer = "Hup Up Attractions"): string {
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${key}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;
}

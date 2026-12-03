import crypto from "node:crypto";
import { signingSecret } from "@/lib/secret";

/**
 * Authenticator-app codes (Phase 1 item O4; Complete Rental System p15 "MFA ... with authenticator-app support, recovery
 * codes"; checklist 602-603). The standard 6-digit, 30-second codes (RFC 6238) that Google Authenticator, Microsoft
 * Authenticator, 1Password and others show. Free: no service, nothing leaves the server.
 */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) (out += B32[(value >>> (bits - 5)) & 31]), (bits -= 5);
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const c of clean) {
    value = (value << 5) | B32.indexOf(c);
    bits += 5;
    if (bits >= 8) (out.push((value >>> (bits - 8)) & 255), (bits -= 8));
  }
  return Buffer.from(out);
}

export function newTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function totpAt(secretB32: string, at: Date, digits = 6, step = 30): string {
  const counter = Math.floor(at.getTime() / 1000 / step);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = crypto.createHmac("sha1", base32Decode(secretB32)).update(msg).digest();
  const off = mac[mac.length - 1] & 15;
  const n = ((mac[off] & 127) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(n % 10 ** digits).padStart(digits, "0");
}

/** The code now, or one step either side (a phone clock a little off). */
export function totpMatches(secretB32: string, code: string, now = new Date()): boolean {
  const c = code.replace(/\D/g, "");
  if (c.length !== 6) return false;
  return [-1, 0, 1].some((k) => {
    const want = Buffer.from(totpAt(secretB32, new Date(now.getTime() + k * 30_000)));
    return crypto.timingSafeEqual(want, Buffer.from(c));
  });
}

/** The link an authenticator app opens (shown as text; no picture service is used). */
export function otpauthLink(secretB32: string, accountName: string): string {
  const issuer = "Hup Up Attractions";
  return `otpauth://totp/${encodeURIComponent(`${issuer}:${accountName}`)}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
}

/* The secret is kept encrypted with a key made from AUTH_SECRET (a database copy alone cannot make codes). */
function key(): Buffer {
  return crypto.createHash("sha256").update(`totp:${signingSecret()}`).digest();
}

export function sealSecret(secretB32: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(secretB32, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${enc.toString("base64url")}.${c.getAuthTag().toString("base64url")}`;
}

export function openSecret(sealed: string): string | null {
  try {
    const [v, iv, enc, tag] = sealed.split(".");
    if (v !== "v1") return null;
    const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Ten one-time recovery codes (shown once; only their hashes are kept). */
export function newRecoveryCodes(): string[] {
  return Array.from({ length: 10 }, () => {
    const s = base32Encode(crypto.randomBytes(5)).slice(0, 8).toLowerCase();
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}

export const recoveryHash = (code: string) => crypto.createHash("sha256").update(`recovery:${code.trim().toLowerCase().replace(/[^a-z2-7]/g, "")}`).digest("hex");

import crypto from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { decryptValue, encryptValue } from "@/lib/api-keys";
import { BUSINESS_NAME } from "@/lib/config";

/**
 * New plan WF-13-8 / WF-14-3 (Website-First p.9: "MFA for Owner and anyone with financial or system access", Dec 3,
 * 2026). A free second step with an authenticator app (TOTP, RFC 6238: 6 digits, 30 seconds), after the password, the
 * texted or emailed code or Google. While the switch mfaRequiredOn is on it is required for the Owner and for anyone
 * whose role has the tick "Must Use Two-Step Sign-in". The first time, the person sets it up and gets 10 one-time
 * recovery codes, shown once and kept only as hashes. Off (default) = sign-in exactly as today.
 */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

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
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function newTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

/** The 6-digit code for this moment (RFC 6238, SHA-1, 30-second steps). */
export function totpAt(secretB32: string, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = crypto.createHmac("sha1", base32Decode(secretB32)).update(counter).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}

/** A code is right for this moment or the 30 seconds before or after (phone clocks drift a little). */
export function verifyTotp(secretB32: string, code: string, at = Date.now()): boolean {
  const c = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return false;
  return [-1, 0, 1].some((w) => crypto.timingSafeEqual(Buffer.from(totpAt(secretB32, at + w * 30_000)), Buffer.from(c)));
}

export function otpauthUrl(secretB32: string, account: string): string {
  const label = encodeURIComponent(`${BUSINESS_NAME}:${account}`);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=${encodeURIComponent(BUSINESS_NAME)}&digits=6&period=30`;
}

const recoveryHash = (code: string) => crypto.createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`two-step:${code.replace(/[\s-]/g, "").toLowerCase()}`).digest("hex");

export function newRecoveryCodes(n = 10): string[] {
  return Array.from({ length: n }, () => {
    const h = crypto.randomBytes(5).toString("hex");
    return `${h.slice(0, 5)}-${h.slice(5)}`;
  });
}

export async function twoStepOn(): Promise<boolean> {
  return ((await getSettings()) as { mfaRequiredOn?: unknown }).mfaRequiredOn === true;
}

/** Whether this person must use the second step now (the switch on, and the Owner or a ticked role). */
export async function twoStepRequired(staff: { userId: number | null; role: string }): Promise<boolean> {
  if (!(await twoStepOn())) return false;
  if (staff.role === "owner") return true;
  const { can } = await import("@/lib/staff-perms");
  return can(staff as never, "action:twoStepRequired");
}

async function account(userId: number) {
  const [u] = await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name, phone: schema.adminUsers.phone, secret: schema.adminUsers.totpSecret, enabledAt: schema.adminUsers.totpEnabledAt, recovery: schema.adminUsers.totpRecoveryHashes }).from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  return u ?? null;
}

/** The state a new sign-in starts in: null (no second step), "verify" (enter the app's code) or "setup" (first time). */
/** The Owner's way back in (phone and recovery codes both lost): set TWO_STEP_OFF=1 in Vercel and no code is asked for. */
export const twoStepEmergencyOff = () => process.env.TWO_STEP_OFF === "1";

export async function stateForNewSession(staff: { userId: number | null; role: string }): Promise<"verify" | "setup" | null> {
  if (twoStepEmergencyOff() || !staff.userId || !(await twoStepRequired(staff))) return null;
  const u = await account(staff.userId);
  return u?.enabledAt && u.secret ? "verify" : "setup";
}

async function audit(action: string, userId: number, after: Record<string, unknown> = {}) {
  await db.insert(schema.auditLog).values({ userId, action, entityType: "admin_user", entityId: String(userId), after: after as never });
}

/** Wrong second-step codes in a row before the sign-in is ended (the person signs in again from the start). */
export const TWO_STEP_TRIES = 5;

async function wrongTries(sessionId: number): Promise<number> {
  const r = (await db.execute(sql`SELECT count(*)::int AS n FROM audit_log WHERE action = 'login.two_step_wrong' AND entity_type = 'admin_session' AND entity_id = ${String(sessionId)}`)).rows[0] as { n?: number } | undefined;
  return Number(r?.n ?? 0);
}

export type TwoStepResult = { ok: boolean; message: string; recoveryCodes?: string[] };

/**
 * Check the second step for this pending session: the app's 6-digit code, or one unused recovery code. Right = the
 * session is fully signed in. Wrong 5 times = the session is ended and the person starts again.
 */
export async function completeTwoStep(sessionId: number, code: string): Promise<TwoStepResult> {
  const [s] = await db.select().from(schema.adminSessions).where(and(eq(schema.adminSessions.id, sessionId), gt(schema.adminSessions.expiresAt, new Date()))).limit(1);
  if (!s?.userId || s.twoStepState !== "verify") return { ok: false, message: "Please sign in again." };
  const u = await account(s.userId);
  if (!u?.secret) return { ok: false, message: "Please sign in again." };
  let ok = verifyTotp(decryptValue(u.secret), code);
  let usedRecovery = false;
  if (!ok && /^[0-9a-f]{5}-?[0-9a-f]{5}$/i.test(code.trim())) {
    const h = recoveryHash(code);
    const left = (u.recovery ?? []).filter((x) => x !== h);
    if (left.length < (u.recovery ?? []).length) {
      // used once: removed only if still there, so the same code can't be used twice at once
      const changed = await db.execute(sql`UPDATE admin_users SET totp_recovery_hashes = ${JSON.stringify(left)}::jsonb WHERE id = ${u.id} AND totp_recovery_hashes @> ${JSON.stringify([h])}::jsonb RETURNING id`);
      ok = changed.rows.length > 0;
      usedRecovery = ok;
    }
  }
  if (!ok) {
    await db.insert(schema.auditLog).values({ userId: s.userId, action: "login.two_step_wrong", entityType: "admin_session", entityId: String(s.id) });
    if ((await wrongTries(s.id)) >= TWO_STEP_TRIES) {
      await db.delete(schema.adminSessions).where(eq(schema.adminSessions.id, s.id));
      await audit("login.two_step_locked", s.userId, { sessionId: s.id });
      return { ok: false, message: "Too many wrong codes. Please sign in again." };
    }
    return { ok: false, message: "That code is not right. Enter the 6 numbers your authenticator app shows now." };
  }
  await db.update(schema.adminSessions).set({ twoStepState: null }).where(eq(schema.adminSessions.id, s.id));
  await audit(usedRecovery ? "login.two_step_recovery_code" : "login.two_step_ok", s.userId, { sessionId: s.id, recoveryLeft: usedRecovery ? (u.recovery ?? []).length - 1 : undefined });
  return { ok: true, message: usedRecovery ? `Signed in with a recovery code. ${(u.recovery ?? []).length - 1} left.` : "Signed in." };
}

/** First time: a new secret for this pending session's person (kept sealed, not yet turned on until a code matches). */
export async function startSetup(sessionId: number): Promise<{ ok: boolean; secret?: string; url?: string; message?: string }> {
  const [s] = await db.select().from(schema.adminSessions).where(and(eq(schema.adminSessions.id, sessionId), gt(schema.adminSessions.expiresAt, new Date()))).limit(1);
  if (!s?.userId || s.twoStepState !== "setup") return { ok: false, message: "Please sign in again." };
  const u = await account(s.userId);
  if (!u) return { ok: false, message: "Please sign in again." };
  // the same secret while the setup page is reopened, until it is confirmed
  let plain = u.secret && !u.enabledAt ? decryptValue(u.secret) : null;
  if (!plain) {
    plain = newTotpSecret();
    await db.update(schema.adminUsers).set({ totpSecret: encryptValue(plain), totpEnabledAt: null }).where(eq(schema.adminUsers.id, u.id));
  }
  return { ok: true, secret: plain, url: otpauthUrl(plain, u.name) };
}

/** First time: the app's code confirms the setup; the 10 recovery codes are returned once (only hashes are kept). */
export async function confirmSetup(sessionId: number, code: string): Promise<TwoStepResult> {
  const [s] = await db.select().from(schema.adminSessions).where(and(eq(schema.adminSessions.id, sessionId), gt(schema.adminSessions.expiresAt, new Date()))).limit(1);
  if (!s?.userId || s.twoStepState !== "setup") return { ok: false, message: "Please sign in again." };
  const u = await account(s.userId);
  if (!u?.secret || u.enabledAt) return { ok: false, message: "Please sign in again." };
  if (!verifyTotp(decryptValue(u.secret), code)) return { ok: false, message: "That code is not right. Enter the 6 numbers your authenticator app shows now." };
  const codes = newRecoveryCodes();
  await db.update(schema.adminUsers).set({ totpEnabledAt: new Date(), totpRecoveryHashes: codes.map(recoveryHash) }).where(eq(schema.adminUsers.id, u.id));
  await db.update(schema.adminSessions).set({ twoStepState: null }).where(eq(schema.adminSessions.id, s.id));
  await audit("login.two_step_set_up", u.id, { recoveryCodes: codes.length });
  return { ok: true, message: "Two-step sign-in is set up.", recoveryCodes: codes };
}

/** The Owner resets someone's two-step sign-in (a lost phone): they set it up again at their next sign-in. */
export async function resetTwoStep(userId: number, byUserId: number | null): Promise<boolean> {
  const done = await db.update(schema.adminUsers).set({ totpSecret: null, totpEnabledAt: null, totpRecoveryHashes: null }).where(eq(schema.adminUsers.id, userId)).returning({ id: schema.adminUsers.id });
  if (!done.length) return false;
  await db.insert(schema.auditLog).values({ userId: byUserId, action: "staff.two_step_reset", entityType: "admin_user", entityId: String(userId) });
  return true;
}

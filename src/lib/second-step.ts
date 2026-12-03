import { and, eq, gt, lt, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { db, schema } from "@/lib/db";
import type { Role } from "@/lib/db/schema";
import { getSettings } from "@/lib/settings";
import { newRecoveryCodes, newTotpSecret, openSecret, otpauthLink, recoveryHash, sealSecret, totpMatches } from "@/lib/totp";

/**
 * O4 two-step sign-in (Complete Rental System p15 "MFA ... authenticator-app support, recovery codes"; checklist 602-603).
 * Off by default (setting signInSecondStep). Built so nobody is ever locked out by turning it on:
 *  - only a person who has set up an app on My Account is asked for its code;
 *  - someone it is required for who has not set it up signs in as today and sees a reminder;
 *  - each person has 10 one-time recovery codes, and the Owner can clear a staff member's app (lost phone);
 *  - SECOND_STEP_OFF=1 in Vercel turns the whole step off at once (the Owner's own way back in).
 * Open question for Abraham (conflict O4/D2): which roles must use it. Today's answer stays "off".
 */
const { adminSessions, adminUsers, auditLog } = schema;
export const SECOND_STEP_TRIES = 5;
export const SECOND_STEP_MINUTES = 10;
export type SecondStepChoice = "off" | "owner" | "owner_admin" | "everyone";

export function stepWantedFor(role: Role, choice: string, env: Record<string, string | undefined> = { SECOND_STEP_OFF: process.env.SECOND_STEP_OFF }): boolean {
  if (env.SECOND_STEP_OFF === "1") return false;
  if (choice === "everyone") return true;
  if (choice === "owner_admin") return role === "owner" || role === "secretary";
  if (choice === "owner") return role === "owner";
  return false;
}

async function choice(): Promise<string> {
  return String((await getSettings()).signInSecondStep ?? "off");
}

/** True when this sign-in must also give the app code: wanted for the role AND the person has set up an app. */
export async function needsSecondStep(userId: number | null, role: Role): Promise<boolean> {
  if (!userId || !stepWantedFor(role, await choice())) return false;
  const [u] = await db.select({ on: adminUsers.totpOnAt }).from(adminUsers).where(eq(adminUsers.id, userId)).limit(1);
  return Boolean(u?.on);
}

/** For the reminder: wanted for this person but not set up yet. */
export async function secondStepReminder(userId: number | null, role: Role): Promise<boolean> {
  if (!userId || !stepWantedFor(role, await choice())) return false;
  const [u] = await db.select({ on: adminUsers.totpOnAt }).from(adminUsers).where(eq(adminUsers.id, userId)).limit(1);
  return !u?.on;
}

async function audit(action: string, userId: number | null, after: Record<string, unknown>) {
  await db.insert(auditLog).values({ userId, action, entityType: "admin_user", entityId: userId ? String(userId) : null, after }).catch((e) => console.error("audit failed", e));
}

/** The session on this browser that is waiting for its app code (10 minutes at most), or null. */
export async function pendingSession(hmac: (v: string) => string) {
  const token = (await cookies()).get("hup_admin")?.value;
  if (!token) return null;
  const [s] = await db
    .select()
    .from(adminSessions)
    .where(and(eq(adminSessions.tokenHash, hmac(token)), eq(adminSessions.secondStepPending, true), gt(adminSessions.expiresAt, new Date()), gt(adminSessions.createdAt, new Date(Date.now() - SECOND_STEP_MINUTES * 60_000))))
    .limit(1);
  return s ?? null;
}

/** Check the app code (or a recovery code) for a waiting session. 5 wrong codes end that sign-in. */
export async function verifySecondStep(sessionId: number, userId: number, code: string): Promise<{ ok: boolean; error?: string; usedRecovery?: boolean }> {
  const counted = await db
    .update(adminSessions)
    .set({ secondStepTries: sql`${adminSessions.secondStepTries} + 1` })
    .where(and(eq(adminSessions.id, sessionId), eq(adminSessions.secondStepPending, true), lt(adminSessions.secondStepTries, SECOND_STEP_TRIES)))
    .returning({ tries: adminSessions.secondStepTries });
  if (!counted.length) {
    await db.delete(adminSessions).where(eq(adminSessions.id, sessionId));
    await audit("login.second_step_locked", userId, {});
    return { ok: false, error: "Too many tries. Sign in again." };
  }
  const [u] = await db.select({ enc: adminUsers.totpSecretEnc, on: adminUsers.totpOnAt }).from(adminUsers).where(eq(adminUsers.id, userId)).limit(1);
  const secret = u?.enc && u.on ? openSecret(u.enc) : null;
  const appOk = Boolean(secret && totpMatches(secret, code));
  const ok = appOk || (await codeIsRight(userId, code));
  const usedRecovery = ok && !appOk;
  if (!ok) {
    const tries = counted[0].tries;
    await audit("login.second_step_failed", userId, { tries });
    if (tries >= SECOND_STEP_TRIES) {
      await db.delete(adminSessions).where(eq(adminSessions.id, sessionId));
      return { ok: false, error: "Too many tries. Sign in again." };
    }
    return { ok: false, error: "That code is not right. Try the newest code in your app." };
  }
  await db.update(adminSessions).set({ secondStepPending: false }).where(eq(adminSessions.id, sessionId));
  await audit("login.second_step_passed", userId, { usedRecovery });
  return { ok: true, usedRecovery };
}

/** Step 1 of setting up: a new secret, kept (encrypted) but not used until a code from the app confirms it. */
export async function beginSetup(userId: number, accountName: string): Promise<{ secret: string; link: string }> {
  const secret = newTotpSecret();
  await db.update(adminUsers).set({ totpSecretEnc: sealSecret(secret), totpOnAt: null }).where(eq(adminUsers.id, userId));
  return { secret, link: otpauthLink(secret, accountName) };
}

/** Step 2: the first code from the app turns it on and gives 10 recovery codes (shown once). */
export async function confirmSetup(userId: number, code: string): Promise<{ ok: boolean; error?: string; recoveryCodes?: string[] }> {
  const [u] = await db.select().from(adminUsers).where(eq(adminUsers.id, userId)).limit(1);
  const secret = u?.totpSecretEnc ? openSecret(u.totpSecretEnc) : null;
  if (!secret) return { ok: false, error: "Start the setup again." };
  if (!totpMatches(secret, code)) return { ok: false, error: "That code is not right. Type the 6 digits your app shows now." };
  const codes = newRecoveryCodes();
  await db.update(adminUsers).set({ totpOnAt: new Date(), recoveryHashes: codes.map(recoveryHash) }).where(eq(adminUsers.id, userId));
  await audit("auth.second_step_set_up", userId, {});
  return { ok: true, recoveryCodes: codes };
}

/** Removes a person's app (they turn it off themselves with a current code, or the Owner clears it for a lost phone). */
export async function clearSecondStep(userId: number, byUserId: number | null): Promise<void> {
  await db.update(adminUsers).set({ totpSecretEnc: null, totpOnAt: null, recoveryHashes: null }).where(eq(adminUsers.id, userId));
  await audit("auth.second_step_cleared", byUserId, { userId });
}

export async function secondStepStatus(userId: number): Promise<{ on: boolean; since: Date | null; recoveryLeft: number }> {
  const [u] = await db.select({ on: adminUsers.totpOnAt, r: adminUsers.recoveryHashes }).from(adminUsers).where(eq(adminUsers.id, userId)).limit(1);
  return { on: Boolean(u?.on), since: u?.on ?? null, recoveryLeft: u?.r?.length ?? 0 };
}

/** A current app code (or an unused recovery code, which is then used up) for this person. */
export async function codeIsRight(userId: number, code: string): Promise<boolean> {
  const [u] = await db.select().from(adminUsers).where(eq(adminUsers.id, userId)).limit(1);
  const secret = u?.totpSecretEnc && u.totpOnAt ? openSecret(u.totpSecretEnc) : null;
  if (secret && totpMatches(secret, code)) return true;
  const h = recoveryHash(code);
  if (!u?.recoveryHashes?.includes(h)) return false;
  const left = await db
    .update(adminUsers)
    .set({ recoveryHashes: sql`(${adminUsers.recoveryHashes}) - ${h}::text` })
    .where(and(eq(adminUsers.id, userId), sql`${adminUsers.recoveryHashes} ? ${h}`))
    .returning({ id: adminUsers.id });
  return left.length > 0;
}

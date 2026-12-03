import bcrypt from "bcryptjs";
import { and, desc, eq, gt } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";

/**
 * New plan EA-3 (Employee App spec p.1; approved by Abraham Dec 3, 2026, 1:39 PM ET): before a sensitive action
 * (a refund, a role or permission change, a data download) the person types their password or PIN again when they last
 * did so (or signed in) more than N minutes ago. Behind reauthOn (All Settings, System, Off): Off = as today, no extra
 * step. Staff only; nothing here reaches a customer. Logged: auth.reauth_ok / auth.reauth_failed.
 */
type St = Record<string, unknown> | null | undefined;
export const reauthOn = (st: St) => st?.reauthOn === true;
export function reauthMinutes(st: St): number {
  const n = Math.round(Number(st?.reauthMinutes));
  return Number.isFinite(n) && n >= 1 && n <= 120 ? n : 10;
}
export const REAUTH_MAX_TRIES = 5;
export const REAUTH_PATH = "/admin/confirm";

type Who = { userId: number | null; sessionId?: number | null };

/** The last time this session's person proved who they are: sign-in time or the last right password here. */
async function lastProof(who: Who): Promise<number> {
  let t = 0;
  if (who.sessionId) {
    const [s] = await db.select({ at: schema.adminSessions.createdAt }).from(schema.adminSessions).where(eq(schema.adminSessions.id, who.sessionId)).limit(1);
    if (s) t = s.at.getTime();
    const [r] = await db
      .select({ at: schema.auditLog.createdAt })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, "auth.reauth_ok"), eq(schema.auditLog.entityType, "admin_session"), eq(schema.auditLog.entityId, String(who.sessionId))))
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    if (r) t = Math.max(t, r.at.getTime());
  }
  return t;
}

/** Whether this person must type their password again first (false while the switch is Off, or without a sign-in). */
export async function needsReauth(who: Who | null, now = Date.now(), st?: St): Promise<boolean> {
  const s = st ?? ((await getSettings()) as unknown as St);
  if (!reauthOn(s) || !who || who.userId === null || !who.sessionId) return false;
  return now - (await lastProof(who)) > reauthMinutes(s) * 60_000;
}

/** For server actions that return { ok, message }: the refusal words, or null when the action may go ahead. */
export async function reauthRefusal(who: Who | null, back: string): Promise<string | null> {
  if (!(await needsReauth(who))) return null;
  return `Please confirm it's you first: type your password on ${REAUTH_PATH}?next=${encodeURIComponent(back)}, then do this again. Nothing was changed.`;
}

/** For downloads (GET routes): a redirect to the confirm page, or null. */
export async function reauthRedirect(who: Who | null, req: Request): Promise<Response | null> {
  if (!(await needsReauth(who))) return null;
  const u = new URL(req.url);
  return Response.redirect(new URL(`${REAUTH_PATH}?next=${encodeURIComponent(u.pathname + u.search)}`, u.origin), 303);
}

/** Only an Admin path may be the place to go back to (never another site). */
export function safeNext(raw: unknown): string {
  const n = String(raw ?? "");
  return /^\/(admin|api\/admin)(\/|\?|$)/.test(n) && !n.startsWith("//") && !/[\r\n\\]/.test(n) ? n : "/admin";
}

async function failedRecently(who: Who, now: number): Promise<number> {
  const rows = await db
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "auth.reauth_failed"), eq(schema.auditLog.entityType, "admin_session"), eq(schema.auditLog.entityId, String(who.sessionId ?? 0)), gt(schema.auditLog.createdAt, new Date(now - 15 * 60_000))));
  return rows.length;
}

/**
 * Checks the typed password (or PIN). Right: noted for this session. Wrong 5 times in 15 minutes: this session is
 * signed out ("signed_out"), so the person signs in again.
 */
export async function confirmIdentity(who: Who, typed: string, now = Date.now()): Promise<"ok" | "wrong" | "signed_out" | "no_password"> {
  if (who.userId === null || !who.sessionId) return "wrong";
  const [u] = await db.select({ pw: schema.adminUsers.passwordHash, pin: schema.adminUsers.pinHash }).from(schema.adminUsers).where(eq(schema.adminUsers.id, who.userId)).limit(1);
  if (!u?.pw && !u?.pin) return "no_password";
  const t = String(typed ?? "");
  const right = Boolean(t) && ((u.pw ? await bcrypt.compare(t, u.pw) : false) || (u.pin ? await bcrypt.compare(t, u.pin) : false));
  const row = { userId: who.userId, entityType: "admin_session", entityId: String(who.sessionId), createdAt: new Date(now) };
  if (right) {
    await db.insert(schema.auditLog).values({ ...row, action: "auth.reauth_ok" });
    return "ok";
  }
  await db.insert(schema.auditLog).values({ ...row, action: "auth.reauth_failed" });
  if ((await failedRecently(who, now)) >= REAUTH_MAX_TRIES) {
    await db.delete(schema.adminSessions).where(eq(schema.adminSessions.id, who.sessionId));
    return "signed_out";
  }
  return "wrong";
}

import crypto from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { signingSecret } from "@/lib/secret";

/**
 * Decided item W18 alternative (Hark for Abraham, Dec 2, 2026, 10:57 PM ET): a website text sign-up confirmed by a YES
 * reply instead of right away. Abraham's decision stays the default: a website sign-up needs no YES (signupCodeMode
 * today). The YES way runs only when the Owner picks it AND has approved both its words (the text asking for YES and the
 * line on the page); with either empty it stays as today.
 *
 * Step 1 saves nothing but a pending row (24 hours) and texts the ask; a YES from that number within 24 hours finishes
 * the sign-up exactly as the website does, with the consent record saying it was proven by the YES reply. Limits: 3 asks
 * per number and 10 per internet address in an hour; only the newest ask counts.
 */
export const SIGNUP_YES_ACTION = "sms.web_signup_yes";
export const VERIFIED_BY_YES = "verified by YES reply";
export const YES_HOURS = 24;

export type YesPending = { status: "pending" | "confirmed" | "finished" | "ended"; expiresAt: string; orders: boolean; promo: boolean; firstName: string; pageUrl: string; ip: string | null; userAgent: string | null };

/** The words, once the Owner approved them; null = the YES way cannot run (as today). */
export function yesWords(s: Record<string, unknown>): { ask: string; pageLine: string } | null {
  const ask = String(s.signupYesAskText ?? "").trim();
  const pageLine = String(s.signupYesPageLine ?? "").trim();
  return ask && pageLine ? { ask, pageLine } : null;
}
export const yesModeOn = (s: Record<string, unknown>) => String(s.signupCodeMode ?? "") === "yes" && yesWords(s) !== null;

export async function yesModeNow(): Promise<{ ask: string; pageLine: string } | null> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  return yesModeOn(s) ? yesWords(s) : null;
}

/** The ask text's own check (Admin): the business name, YES, and STOP. */
export function checkYesAsk(v: string): string | null {
  const t = String(v ?? "").trim();
  if (!t) return null;
  if (t.length > 320) return "Keep the text under 320 letters.";
  if (!/Hup Up Attractions/.test(t)) return "Start with the business name, Hup Up Attractions.";
  if (!/\bYES\b/.test(t)) return "Ask the customer to reply YES.";
  if (!/\bSTOP\b/.test(t)) return "Say how to stop (reply STOP).";
  return null;
}

export function yesToken(phone: string, id: number): string {
  return crypto.createHmac("sha256", signingSecret()).update(`signup-yes:${phone}:${id}`).digest("hex");
}

/** Step 1: the pending row under locks (so many requests at once can't pass the count); "limit" when over. */
export async function createYesPending(x: { phone: string; ip: string | null; userAgent: string | null; orders: boolean; promo: boolean; firstName: string; pageUrl: string }, now = new Date()): Promise<number | "limit"> {
  const since = new Date(now.getTime() - 3600 * 1000);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"signup-yes-phone:" + x.phone}))`);
    if (x.ip) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"signup-yes-ip:" + x.ip}))`);
    const count = async (cond: ReturnType<typeof eq>) => Number((await tx.select({ n: sql<number>`count(*)` }).from(schema.auditLog).where(and(eq(schema.auditLog.action, SIGNUP_YES_ACTION), gt(schema.auditLog.createdAt, since), cond)))[0]?.n ?? 0);
    if ((await count(eq(schema.auditLog.entityId, x.phone))) >= 3) return "limit" as const;
    if (x.ip && (await count(eq(schema.auditLog.ip, x.ip))) >= 10) return "limit" as const;
    const open = await tx.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, SIGNUP_YES_ACTION), eq(schema.auditLog.entityId, x.phone), sql`${schema.auditLog.after}->>'status' = 'pending'`));
    for (const r of open) await tx.update(schema.auditLog).set({ after: { ...(r.after as YesPending), status: "ended" } }).where(eq(schema.auditLog.id, r.id));
    const after: YesPending = { status: "pending", expiresAt: new Date(now.getTime() + YES_HOURS * 3600 * 1000).toISOString(), orders: x.orders, promo: x.promo, firstName: x.firstName.slice(0, 60), pageUrl: x.pageUrl, ip: x.ip, userAgent: x.userAgent };
    const [row] = await tx.insert(schema.auditLog).values({ action: SIGNUP_YES_ACTION, entityType: "phone", entityId: x.phone, ip: x.ip, after }).returning({ id: schema.auditLog.id });
    return row.id;
  });
}

export async function endYesPending(id: number) {
  const [r] = await db.select().from(schema.auditLog).where(eq(schema.auditLog.id, id));
  if (r) await db.update(schema.auditLog).set({ after: { ...(r.after as YesPending), status: "ended" } }).where(eq(schema.auditLog.id, id));
}

/**
 * A YES from this number: the newest open ask (within 24 hours) is confirmed once (atomic), then the sign-up is
 * finished by the website's own steps. Returns true when a sign-up was finished.
 */
export async function takeSignupYes(phone: string, now = new Date()): Promise<boolean> {
  const rows = await db
    .update(schema.auditLog)
    .set({ after: sql`jsonb_set(${schema.auditLog.after}, '{status}', '"confirmed"')` })
    .where(and(eq(schema.auditLog.action, SIGNUP_YES_ACTION), eq(schema.auditLog.entityId, phone), sql`${schema.auditLog.after}->>'status' = 'pending'`, sql`(${schema.auditLog.after}->>'expiresAt')::timestamptz > ${now.toISOString()}::timestamptz`))
    .returning({ id: schema.auditLog.id });
  if (!rows.length) return false;
  const id = Math.max(...rows.map((r) => r.id));
  const { finishSignUpAfterYes } = await import("@/app/text-alerts/actions");
  return finishSignUpAfterYes(phone, id, yesToken(phone, id));
}

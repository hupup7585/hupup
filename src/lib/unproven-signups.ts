/**
 * WB-54 (deep check website, Dec 2, 2026): website promotions sign-ups saved without proof (before the phone code
 * check; signup-code.ts unprovenWebPromo). Admin > Campaigns lists them. What to do with them (Admin choice):
 *  - leave (today): as now (they are kept out of promotions only once the code check runs on the live site).
 *  - ask: the Owner can send each one, once, a short text asking to reply YES to keep getting offers. A YES within 7
 *    days records a promotions consent from the phone itself (which proves the number). The text is the Owner's
 *    approved words (unprovenAskText); while it is empty nothing can be sent. Owner only, never automatic.
 *  - exclude: they get no promotional text until they sign up again (code, JOIN, START or YES), on the live site too.
 */
import { and, desc, eq, gt, gte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

export const UNPROVEN_MODES = ["leave", "ask", "exclude"] as const;
export type UnprovenMode = (typeof UNPROVEN_MODES)[number];
export const KEEP_OFFERS_ASK_ACTION = "promo.keep_offers_ask";
/** Draft for the Owner to review; never sent: the Owner saves his own approved words in Admin. */
export const KEEP_OFFERS_ASK_DRAFT = "Hup Up Attractions: You signed up for our offers on our website. Reply YES to keep getting them. Reply STOP to stop.";

export function unprovenMode(s: Record<string, unknown>): UnprovenMode {
  const v = String(s.unprovenSignupMode ?? "leave");
  return (UNPROVEN_MODES as readonly string[]).includes(v) ? (v as UnprovenMode) : "leave";
}

type Exec = Pick<typeof db, "select">;

/** Promotions are refused for this number: the code check runs (as today), or the Owner chose exclude. */
export async function unprovenBlocksPromo(to: string, exec: Exec = db): Promise<boolean> {
  const sc = await import("@/lib/signup-code");
  let on = sc.signupCodeActive();
  if (!on) {
    try {
      const { getSettings } = await import("@/lib/settings");
      const s = (await getSettings()) as Record<string, unknown>;
      const { SIGNUP_CODE_WORDS_APPROVED } = await import("@/lib/signup-code-copy");
      on = unprovenMode(s) === "exclude" || (await import("@/lib/signup-code-mode")).codeCheckOn(s, process.env, SIGNUP_CODE_WORDS_APPROVED); // WB-34
    } catch {
      on = false;
    }
  }
  return on && (await sc.unprovenWebPromo(to, exec));
}

export type UnprovenRow = { phone: string; signedUpAt: Date; asked: Date | null };

/** The unproven numbers, newest sign-up first, with when we asked (ask mode). */
export async function listUnproven(): Promise<UnprovenRow[]> {
  const { UNPROVEN_FROM, unprovenWebPromo } = await import("@/lib/signup-code");
  const rows = await db
    .select({ phone: schema.smsConsents.phone, at: sql<Date>`max(${schema.smsConsents.createdAt})` })
    .from(schema.smsConsents)
    .where(and(eq(schema.smsConsents.scope, "marketing"), eq(schema.smsConsents.source, "web"), gt(schema.smsConsents.createdAt, UNPROVEN_FROM)))
    .groupBy(schema.smsConsents.phone);
  const out: UnprovenRow[] = [];
  for (const r of rows) {
    if (!(await unprovenWebPromo(r.phone))) continue;
    const [a] = await db.select({ at: schema.auditLog.createdAt }).from(schema.auditLog).where(and(eq(schema.auditLog.action, KEEP_OFFERS_ASK_ACTION), eq(schema.auditLog.entityId, r.phone))).orderBy(desc(schema.auditLog.id)).limit(1);
    out.push({ phone: r.phone, signedUpAt: new Date(r.at), asked: a?.at ?? null });
  }
  return out.sort((a, b) => b.signedUpAt.getTime() - a.signedUpAt.getTime());
}

/** Ask mode: one text to each unproven number never asked before. Returns how many were sent. */
export async function sendKeepOffersAsks(userId: number | null): Promise<{ sent: number; error?: string }> {
  const { getSettings } = await import("@/lib/settings");
  const s = (await getSettings()) as Record<string, unknown>;
  if (unprovenMode(s) !== "ask") return { sent: 0, error: "Choose ask first (Unproven sign-ups: what to do)." };
  const body = String(s.unprovenAskText ?? "").trim();
  if (!body) return { sent: 0, error: "Save your approved words for the text first (Unproven sign-ups: the text asking for YES)." };
  const { sendMessage } = await import("@/lib/sms");
  let sent = 0;
  for (const r of await listUnproven()) {
    if (r.asked) continue; // once per number, for good
    // claim before sending so two presses never text twice
    const [claim] = await db.insert(schema.auditLog).values({ action: KEEP_OFFERS_ASK_ACTION, entityType: "phone", entityId: r.phone, userId, after: { answered: false } }).returning({ id: schema.auditLog.id });
    const res = await sendMessage({ to: r.phone, body, kind: "system", event: "keep_offers_ask" });
    if (res.sent) sent++;
    else await db.update(schema.auditLog).set({ after: { answered: false, notSent: res.blocked ?? res.error ?? "not sent" } }).where(eq(schema.auditLog.id, claim.id));
  }
  return { sent };
}

/** A YES within 7 days of our ask: records a promotions consent from the phone (proves the number). Once. */
export async function takeKeepOffersYes(phone: string, customerId: number | null, now = new Date()): Promise<boolean> {
  const since = new Date(now.getTime() - 7 * 86_400_000);
  const [r] = await db
    .select()
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, KEEP_OFFERS_ASK_ACTION), eq(schema.auditLog.entityId, phone), gte(schema.auditLog.createdAt, since)))
    .orderBy(desc(schema.auditLog.id))
    .limit(1);
  if (!r || (r.after as { answered?: boolean; notSent?: string } | null)?.answered || (r.after as { notSent?: string } | null)?.notSent) return false;
  const done = await db
    .update(schema.auditLog)
    .set({ after: { answered: true, at: now.toISOString() } })
    .where(and(eq(schema.auditLog.id, r.id), sql`${schema.auditLog.after}->>'answered' = 'false'`))
    .returning({ id: schema.auditLog.id });
  if (!done.length) return false;
  await db.insert(schema.smsConsents).values({ customerId, phone, scope: "marketing", action: "opt_in", source: "sms", method: "reply", wording: "Replied YES to keep getting offers", response: "YES" });
  return true;
}

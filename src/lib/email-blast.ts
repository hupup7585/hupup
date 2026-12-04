/**
 * A527 (register proof pass, Dec 3, 2026): an email newsletter / promotional email to customers, behind
 * emailBlastOn (Off by default). Owner only. The Owner writes the subject and words each time (like a text campaign).
 * - Who gets it (emailBlastAudience): "promo_consent" (default: customers who said yes to promotions) or
 *   "all_with_email" (every customer with an email; the law allows it with an unsubscribe link, but Abraham's text
 *   rules are stricter, so this choice is his).
 * - Every email is a promotional email: unsubscribe link and the business mailing address at the bottom; an address
 *   that unsubscribed is skipped (src/lib/notify.ts).
 * - At most emailBlastPerDay a day (90 to start; the Resend free plan allows 100 a day, 3,000 a month). The rest go
 *   with "Send to the Rest" on a later day; nobody gets the same newsletter twice.
 */
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";

export type Blast = { id: string; subject: string; body: string; createdAt: string; sent: string[] };
const KEY = (id: string) => `email_blast:${id}`;
export const BLAST_ERRORS = { off: "Email newsletters are Off (Settings).", subject: "Write a subject (up to 150 characters).", words: "Write the email (up to 5,000 characters).", none: "Nobody to send to.", missing: "That newsletter was not found.", rest: "Newsletters are not sent on Shabbos or Yom Tov. Send it after." } as const;

export function perDayOf(v: unknown) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 && n <= 3000 ? n : 90;
}

/** The addresses for the chosen audience, lower case, one each. */
export async function blastAudience(audience: unknown): Promise<string[]> {
  const c = schema.customers;
  const rows = await db.select({ email: c.email }).from(c).where(and(isNotNull(c.email), audience === "all_with_email" ? undefined : eq(c.marketingOptIn, true)));
  return [...new Set(rows.map((r) => String(r.email).trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))];
}

async function sentToday(now: Date): Promise<number> {
  const r = await db.execute(sql`SELECT coalesce(sum((after->>'sent')::int), 0)::int AS n FROM audit_log WHERE action = 'email_blast.sent' AND created_at >= ${new Date(now.getTime() - 86400_000).toISOString()}::timestamptz`);
  return Number((r.rows[0] as { n?: number } | undefined)?.n ?? 0);
}

export async function getBlast(id: string): Promise<Blast | null> {
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, KEY(id)));
  return (row?.value as Blast) ?? null;
}

async function saveBlast(b: Blast) {
  await db.insert(schema.appSettings).values({ key: KEY(b.id), value: b }).onConflictDoUpdate({ target: schema.appSettings.key, set: { value: b, updatedAt: new Date() } });
}

/** Start a newsletter (or continue one with its id): sends up to the day's limit; returns how many went and are left. */
export async function sendBlast(input: { id?: string; subject?: string; body?: string }, by: { userId: number | null }, now = new Date()): Promise<{ ok: false; error: keyof typeof BLAST_ERRORS } | { ok: true; id: string; sent: number; left: number }> {
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  if (st.emailBlastOn !== true) return { ok: false, error: "off" };
  // audit (Dec 3, 2026): never on Shabbos or Yom Tov
  if ((await import("@/lib/jewish-calendar")).bookingLock(now, st as never).locked) return { ok: false, error: "rest" };
  let b: Blast | null;
  if (input.id) {
    b = await getBlast(input.id);
    if (!b) return { ok: false, error: "missing" };
  } else {
    const subject = String(input.subject ?? "").trim();
    const body = String(input.body ?? "").trim();
    if (!subject || subject.length > 150) return { ok: false, error: "subject" };
    if (!body || body.length > 5000) return { ok: false, error: "words" };
    b = { id: String(now.getTime()), subject, body, createdAt: now.toISOString(), sent: [] };
  }
  const all = await blastAudience(st.emailBlastAudience);
  const todo = all.filter((e) => !b!.sent.includes(e));
  if (!todo.length && !b.sent.length) return { ok: false, error: "none" };
  const room = Math.max(0, perDayOf(st.emailBlastPerDay) - (await sentToday(now)));
  const { sendEmail } = await import("@/lib/notify");
  let sent = 0;
  for (const to of todo.slice(0, room)) {
    const r = await sendEmail(to, b.subject, b.body, [], { promo: true }).catch(() => ({ sent: false }));
    b.sent.push(to); // tried once: never twice, even if it failed (an unsubscribed address stays skipped)
    if (r.sent) sent++;
    await saveBlast(b); // audit (Dec 4, 2026): kept after each email, so a run cut short (time limit) never emails anyone twice
  }
  await saveBlast(b);
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "email_blast.sent", entityType: "email_blast", entityId: b.id, after: { subject: b.subject, sent, tried: Math.min(room, todo.length), audience: st.emailBlastAudience ?? "promo_consent" } });
  return { ok: true, id: b.id, sent, left: Math.max(0, todo.length - room) };
}

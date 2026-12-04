/**
 * WF-34, CR-B18, CR-B143 (register proof pass, Dec 3, 2026): the "dead-letter" list: background work that gave up
 * after its retries, in one place, with Try Again where that is safe. Behind deadLetterListOn (Off by default):
 * - held emails that failed all their tries (Try Again = their tries start over; the next 3-hourly run sends them, and an
 *   email that did reach the customer is marked sent, never sent twice);
 * - texts that failed or were not delivered in the last 7 days (shown; a text is re-sent by staff in Messages);
 * - scheduled jobs whose last run failed (Try Again = Run Again on the jobs list, O18).
 * Nothing is deleted.
 */
import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { HELD_MAX_TRIES } from "@/lib/held-emails";

export type DeadLetters = {
  emails: { id: number; to: string; subject: string; error: string | null; tries: number; at: Date }[];
  texts: { id: number; to: string | null; event: string | null; error: string | null; at: Date }[];
  jobs: { name: string; error: string | null; at: Date }[];
};

export async function deadLetters(now = new Date()): Promise<DeadLetters> {
  const h = schema.heldEmails;
  const emails = await db.select({ id: h.id, to: h.toAddress, subject: h.subject, error: h.error, tries: h.tries, at: h.sendAt }).from(h).where(and(isNull(h.sentAt), gte(h.tries, HELD_MAX_TRIES))).orderBy(desc(h.sendAt)).limit(100);
  const m = schema.messages;
  const texts = await db.select({ id: m.id, to: m.toNumber, event: m.event, error: m.errorMessage, at: m.createdAt }).from(m).where(and(eq(m.direction, "out"), inArray(m.status, ["failed", "undelivered"]), gte(m.createdAt, new Date(now.getTime() - 7 * 86400_000)))).orderBy(desc(m.createdAt)).limit(100);
  const { jobHealth } = await import("@/lib/job-health");
  const jobs = (await jobHealth(now)).filter((j) => j.ok === false).map((j) => ({ name: j.name, error: j.error, at: j.at }));
  return { emails, texts: texts.map((t) => ({ ...t, to: t.to ? `...${t.to.slice(-4)}` : null })), jobs };
}

/** Try Again for one held email that gave up: its tries start over. Writes the Activity log. */
export async function retryHeldEmail(id: number, by: { userId: number | null }): Promise<boolean> {
  const h = schema.heldEmails;
  const [row] = await db.update(h).set({ tries: 0, claimedAt: null, sendAt: sql`LEAST(${h.sendAt}, now())` }).where(and(eq(h.id, id), isNull(h.sentAt), gte(h.tries, HELD_MAX_TRIES))).returning({ id: h.id });
  if (!row) return false;
  await db.insert(schema.auditLog).values({ userId: by.userId, action: "dead_letter.retry", entityType: "held_email", entityId: String(id) });
  return true;
}

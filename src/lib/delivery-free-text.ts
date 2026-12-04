import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Decided item A42 (Abraham, Nov 4, 2026): Delivery staff send template texts only (the default). The listed
 * alternative, deliveryFreeTextOn (All Settings, Delivery, Off): a driver may write their own message to the stop's
 * customer, and it goes out only after the Owner reads it and presses Approve and Send on Deliveries (the Owner's OK
 * is the approval of those words). Each request, approval and decline is in the Activity log.
 */
export const deliveryFreeTextOn = (st: Record<string, unknown> | null | undefined) => st?.deliveryFreeTextOn === true;
export const FREE_TEXT_MAX = 320;
export function checkFreeText(text: string): string | null {
  const t = String(text ?? "").trim();
  if (!t) return "Write the message first.";
  if (t.length > FREE_TEXT_MAX) return `At most ${FREE_TEXT_MAX} characters.`;
  if (/[<>]/.test(t)) return "Without < or >.";
  return null;
}

export type FreeTextRequest = { id: number; orderId: number; text: string; by: string; at: Date };
const REQ = "delivery.free_text_request";
const DONE = ["delivery.free_text_sent", "delivery.free_text_declined"];

export async function requestFreeText(orderId: number, text: string, who: { userId: number | null; name: string }) {
  const [r] = await db.insert(schema.auditLog).values({ userId: who.userId, action: REQ, entityType: "order", entityId: String(orderId), after: { text: text.trim(), by: who.name } }).returning({ id: schema.auditLog.id });
  return r.id;
}

/** Requests not yet approved or declined, newest first. */
export async function waitingFreeTexts(): Promise<FreeTextRequest[]> {
  const reqs = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, REQ)).orderBy(desc(schema.auditLog.createdAt)).limit(200);
  if (!reqs.length) return [];
  const done = await db.select({ entityId: schema.auditLog.entityId }).from(schema.auditLog).where(and(inArray(schema.auditLog.action, DONE), eq(schema.auditLog.entityType, "free_text")));
  const closed = new Set(done.map((d) => d.entityId));
  return reqs
    .filter((r) => !closed.has(String(r.id)))
    .map((r) => {
      const a = (r.after ?? {}) as { text?: string; by?: string };
      return { id: r.id, orderId: Number(r.entityId), text: String(a.text ?? ""), by: String(a.by ?? ""), at: r.createdAt };
    });
}

export async function closeFreeText(id: number, sent: boolean, ownerId: number | null, extra: Record<string, unknown> = {}) {
  await db.insert(schema.auditLog).values({ userId: ownerId, action: sent ? DONE[0] : DONE[1], entityType: "free_text", entityId: String(id), after: extra });
}

/**
 * Audit Dec 4 (Other): one decision per request. Two Approve taps at once (or on two devices) both found it waiting
 * and the customer got the text twice. The first tap claims the request (under a lock); a later tap finds it claimed
 * or closed. A send that fails lets the claim go, so the Owner can try again.
 */
export async function claimFreeText(id: number, now = new Date()): Promise<number | null> {
  const { sql } = await import("drizzle-orm");
  const { claimKey } = await import("@/lib/action-claims");
  const key = `free-text:${id}`;
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${key}))`);
    const [closed] = await tx.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(inArray(schema.auditLog.action, DONE), eq(schema.auditLog.entityType, "free_text"), eq(schema.auditLog.entityId, String(id)))).limit(1);
    if (closed) return null;
    return claimKey(tx as never, key, 10 * 60, now);
  });
}

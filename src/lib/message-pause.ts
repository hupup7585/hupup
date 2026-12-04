import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan CR-20-2 (Complete spec p.17; approved by Abraham Dec 3, 2026, 1:39 PM ET): "Pause automatic messages" on an
 * order. While paused, the automatic customer messages for that order (the Owner's own triggers, the review request and
 * the automatic on-the-way text)
 * are skipped, and each skip is logged once. Messages staff send by hand are not affected. Behind messagePauseOn
 * (All Settings, Texts and emails, Off): Off = the button is hidden and nothing is skipped, as today.
 * Kept in the activity log: order.messages_paused / order.messages_resumed (the latest one counts).
 */
export const messagePauseOn = (st: Record<string, unknown> | null | undefined) => st?.messagePauseOn === true;
const PAUSE = "order.messages_paused";
const RESUME = "order.messages_resumed";

/** The orders (of these) whose automatic messages are paused. */
export async function pausedOrders(orderIds: number[]): Promise<Set<number>> {
  const out = new Set<number>();
  if (!orderIds.length) return out;
  const rows = await db
    .select({ id: schema.auditLog.id, action: schema.auditLog.action, entityId: schema.auditLog.entityId })
    .from(schema.auditLog)
    .where(and(inArray(schema.auditLog.action, [PAUSE, RESUME]), eq(schema.auditLog.entityType, "order"), inArray(schema.auditLog.entityId, orderIds.map(String))))
    .orderBy(desc(schema.auditLog.id));
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.entityId ?? "")) continue;
    seen.add(r.entityId ?? "");
    if (r.action === PAUSE) out.add(Number(r.entityId));
  }
  return out;
}
export const isPaused = async (orderId: number) => (await pausedOrders([orderId])).has(orderId);

/** Pauses or resumes; false = no change. */
export async function setPaused(orderId: number, paused: boolean, userId: number | null): Promise<boolean> {
  if ((await isPaused(orderId)) === paused) return false;
  await db.insert(schema.auditLog).values({ userId, action: paused ? PAUSE : RESUME, entityType: "order", entityId: String(orderId) });
  return true;
}

/** For the senders: true = skip this order (switch on and paused); the skip is logged once per message. */
export async function skipPaused(st: Record<string, unknown> | null | undefined, orderId: number, what: string): Promise<boolean> {
  if (!messagePauseOn(st) || !(await isPaused(orderId))) return false;
  const key = `${orderId}:${what}`;
  const [had] = await db.select({ id: schema.auditLog.id }).from(schema.auditLog).where(and(eq(schema.auditLog.action, "order.message_skipped_paused"), eq(schema.auditLog.entityId, key))).limit(1);
  if (!had) await db.insert(schema.auditLog).values({ userId: null, action: "order.message_skipped_paused", entityType: "order_message", entityId: key, after: { orderId, what } });
  return true;
}

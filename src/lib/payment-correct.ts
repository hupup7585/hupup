import { and, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { orderNumber } from "@/lib/order-number";

/**
 * Correct a recorded payment amount (Q57, Abraham, Dec 1, 2026, 10:32 PM ET): Owner only. The amount recorded as paid on
 * the order is set to the right figure. A note keeps the old amount, who changed it, when and why (a reason is required).
 * It never charges or refunds a card: only the record changes (the order, Books and the activity log).
 */
export type CorrectResult = { ok: boolean; message: string };

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
export const CORRECT_MAX_CENTS = 100_000_000;

export async function correctPaidAmount(orderId: number, newCents: number, reason: string, by: { userId: number | null; name: string }): Promise<CorrectResult> {
  const why = String(reason ?? "").trim().slice(0, 500);
  if (!why) return { ok: false, message: "Say why the amount is being corrected." };
  if (!Number.isInteger(newCents) || newCents < 0 || newCents > CORRECT_MAX_CENTS) return { ok: false, message: "Enter the right amount paid (0 or more)." };
  const done = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`);
    const [o] = await tx.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    if (!o) return { ok: false, message: "Order not found" } as const;
    const old = o.paidCents;
    if (old === newCents) return { ok: false, message: `The amount paid is already ${usd(newCents)}.` } as const;
    const when = new Date().toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
    const note = `Payment amount corrected from ${usd(old)} to ${usd(newCents)} by ${by.name} on ${when} ET: ${why}. No card was charged or refunded. `;
    await tx.update(schema.orders).set({ paidCents: newCents, updatedAt: new Date(), notes: sql`COALESCE(${schema.orders.notes}, '') || ${note}` }).where(eq(schema.orders.id, orderId));
    await tx.insert(schema.auditLog).values({ userId: by.userId, action: "order.payment_corrected", entityType: "order", entityId: String(orderId), before: { paidCents: old }, after: { paidCents: newCents, reason: why, by: by.name } });
    return { ok: true, old } as const;
  });
  if (!done.ok) return done;
  await correctBooks(orderId, done.old, newCents, why, by.userId);
  return { ok: true, message: `Corrected: paid is now ${usd(newCents)} (was ${usd(done.old)}).` };
}

/**
 * Books follows the record: money taken off reverses a booking payment of exactly that amount when there is one (its
 * tax and delivery parts come off with it); otherwise a correction line of the difference. Money added is booked like a
 * payment (split into rental, delivery and tax). Never throws into the correction.
 */
async function correctBooks(orderId: number, old: number, now: number, why: string, userId: number | null) {
  try {
    const { addEntry, recordBookingPayment, reverseEntry } = await import("@/lib/books");
    const delta = now - old;
    if (delta > 0) return void (await recordBookingPayment(orderId, delta, "other", null, undefined, { notes: `Payment correction on order #${orderNumber(orderId)}: ${why}` }));
    const corrected = db.select({ id: schema.bookEntries.correctsId }).from(schema.bookEntries).where(sql`${schema.bookEntries.correctsId} IS NOT NULL`);
    const [same] = await db
      .select({ id: schema.bookEntries.id })
      .from(schema.bookEntries)
      .where(and(eq(schema.bookEntries.orderId, orderId), eq(schema.bookEntries.kind, "income"), eq(schema.bookEntries.amountCents, -delta), isNull(schema.bookEntries.correctsId), sql`${schema.bookEntries.id} NOT IN (${corrected})`))
      .orderBy(sql`${schema.bookEntries.id} DESC`)
      .limit(1);
    if (same) return void (await reverseEntry(same.id, `Payment correction on order #${orderNumber(orderId)}: ${why}`, userId));
    // no payment of exactly that amount: a correction line of the difference, tied to the order's latest booking payment
    const [last] = await db
      .select({ id: schema.bookEntries.id })
      .from(schema.bookEntries)
      .where(and(eq(schema.bookEntries.orderId, orderId), eq(schema.bookEntries.kind, "income"), eq(schema.bookEntries.source, "auto"), isNull(schema.bookEntries.correctsId)))
      .orderBy(sql`${schema.bookEntries.id} DESC`)
      .limit(1);
    if (!last) return; // nothing was booked for this order, so there is nothing to take off
    const { todayISO } = await import("@/lib/dates");
    const { firstOpenDate } = await import("@/lib/books");
    await addEntry({ entryDate: await firstOpenDate(todayISO()), kind: "income", category: "Bookings", amountCents: delta, rentalCents: delta, method: "other", orderId, notes: `Payment correction on order #${orderNumber(orderId)}: ${why}`, source: "manual", correctsId: last.id }, userId);
  } catch (e) {
    console.error("books: payment correction not booked", orderId, e);
    await (await import("@/lib/books")).booksFailed({ what: "payment correction", orderId, cents: now - old, method: "other" }, e);
  }
}

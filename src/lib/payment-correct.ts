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

/** Runs inside the correction's locked step (the order row held): a refusal message stops it, nothing changed. */
export type CorrectGuard = (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<string | null>;

export async function correctPaidAmount(orderId: number, newCents: number, reason: string, by: { userId: number | null; name: string }, expectOldCents?: number, guard?: CorrectGuard): Promise<CorrectResult> {
  const why = String(reason ?? "").trim().slice(0, 500);
  if (!why) return { ok: false, message: "Say why the amount is being corrected." };
  if (!Number.isInteger(newCents) || newCents < 0 || newCents > CORRECT_MAX_CENTS) return { ok: false, message: "Enter the right amount paid (0 or more)." };
  const done = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`);
    const [o] = await tx.select().from(schema.orders).where(eq(schema.orders.id, orderId));
    if (!o) return { ok: false, message: "Order not found" } as const;
    const old = o.paidCents;
    // Audit (Admin, Dec 3, 2026): an approved request is applied only while the amount paid is still what it was when it
    // was asked (checked under the row lock); a payment that came in since would otherwise be wiped off the order
    if (expectOldCents !== undefined && old !== expectOldCents)
      return { ok: false, message: `Not changed: the amount paid is now ${usd(old)}, not the ${usd(expectOldCents)} it was. Check the amount and correct it again.` } as const;
    if (old === newCents) return { ok: false, message: `The amount paid is already ${usd(newCents)}.` } as const;
    // Payments audit (Dec 3, 2026): the Owner's decision on a Secretary's request is checked and written in this same
    // locked step, after every other check (a refusal here writes nothing), so an Approve and a Decline at the same
    // moment can never both happen
    const refused = guard ? await guard(tx) : null;
    if (refused) return { ok: false, message: refused } as const;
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
 * The parts of a correction that lowers what was paid (delta < 0): each of tax, delivery and services is brought to the
 * order's share of the new amount paid, less what the books already hold for it; the rest is rental.
 */
export async function correctionParts(orderId: number, now: number, delta: number) {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  if (!o) return { rentalCents: delta, taxCents: 0, deliveryCents: 0, servicesCents: 0, taxExempt: false };
  const total = o.totalCents ?? o.subtotalCents;
  const booked = (
    await db.execute(sql`SELECT
        coalesce(sum(CASE WHEN kind = 'refund' THEN -tax_cents ELSE tax_cents END), 0)::int AS tax,
        coalesce(sum(CASE WHEN kind = 'refund' THEN 0 ELSE delivery_cents END), 0)::int AS delivery,
        coalesce(sum(CASE WHEN kind = 'refund' THEN 0 ELSE services_cents END), 0)::int AS services
      FROM book_entries WHERE order_id = ${orderId} AND kind IN ('income', 'refund')`)
  ).rows[0] as { tax: number; delivery: number; services: number } | undefined;
  const paid = Math.max(0, Math.min(now, total));
  let room = -delta;
  const off = (x: number, already: number) => {
    const target = total > 0 ? Math.round((x * paid) / total) : 0;
    const p = Math.max(0, Math.min(room, Number(already ?? 0) - target));
    room -= p;
    return -p;
  };
  const exempt = Boolean(o.taxExempt);
  const taxCents = exempt ? 0 : off(o.taxCents, booked?.tax ?? 0);
  const deliveryCents = off(o.deliveryFeeCents, booked?.delivery ?? 0);
  const servicesCents = off(o.servicesCents, booked?.services ?? 0);
  return { rentalCents: delta - taxCents - deliveryCents - servicesCents, taxCents, deliveryCents, servicesCents, taxExempt: exempt };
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
    // Books deep check B-02 (Dec 3, 2026): the difference comes off each part by the order's own shares (as a payment is
    // split), so the sales tax collected drops with it; before, all of it came off rental and none off the tax
    const parts = await correctionParts(orderId, now, delta);
    await addEntry({ entryDate: await firstOpenDate(todayISO()), kind: "income", category: "Bookings", amountCents: delta, ...parts, method: "other", orderId, notes: `Payment correction on order #${orderNumber(orderId)}: ${why}`, source: "manual", correctsId: last.id }, userId);
  } catch (e) {
    console.error("books: payment correction not booked", orderId, e);
    await (await import("@/lib/error-log")).logProblem("Books: a payment correction could not be booked", e, orderId); // O-21
    await (await import("@/lib/books")).booksFailed({ what: "payment correction", orderId, cents: now - old, method: "other" }, e);
  }
}

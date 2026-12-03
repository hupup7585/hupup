import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Decision (Abraham, Nov 30, 2026, 10:05 PM ET, approved, via Hark): CANCEL ASKS TO REFUND.
 *
 * When an order with money paid by card is cancelled in Admin, right after the cancel reason the Owner is asked
 * "Refund $X to the card ending NNNN?" with Confirm and Cancel. X starts at the full card money not yet refunded and can
 * be lowered (to keep a cancellation fee).
 *  - Confirm: the existing refund (Sola or Stripe, whichever took the payment; src/lib/refunds.ts), booked in Bookkeeping
 *    as a refund; the part kept is booked as a cancellation fee.
 *  - Cancel: the order stays cancelled with no refund; the order shows "Paid $X, not refunded".
 *  - Cash or check: no card refund; the order shows "Paid $X by cash, not refunded" ("by check").
 * Each card payment gets its own line (an order paid on two cards is asked once per card).
 *
 * The Admin session's Edit Order screen calls the same functions when an edit lowers the total (mode "edit", with
 * `upToCents` = how much the total went down): the same question, no cancellation fee is booked.
 */

import { money, notRefundedLine, refundOfferQuestion, type CardOffer, type RefundMode, type RefundOffer } from "@/lib/cancel-refund-words";
export { refundOfferQuestion, notRefundedLine, type CardOffer, type RefundMode, type RefundOffer };

/** The card ending of one charge: the approved-payment record (Sola, Stripe), the phone card try, else the order's. */
async function last4For(ref: string, fallback: string | null): Promise<string | null> {
  const a = (await db.execute(sql`SELECT after->>'cardLast4' AS l FROM audit_log WHERE action = 'payment.approved' AND after->>'solaRef' = ${ref} AND COALESCE(after->>'cardLast4', '') <> '' ORDER BY id DESC LIMIT 1`)).rows[0] as { l?: string } | undefined;
  if (a?.l && /^\d{4}$/.test(a.l)) return a.l;
  const [t] = await db.select({ l: schema.phonepayAttempts.last4 }).from(schema.phonepayAttempts).where(eq(schema.phonepayAttempts.solaRef, ref)).limit(1);
  if (t?.l && /^\d{4}$/.test(t.l)) return t.l;
  return fallback && /^\d{4}$/.test(fallback) ? fallback : null;
}

/**
 * What was paid and is not refunded, in Abraham's approved words: "Paid $X by cash, not refunded", "Paid $X by check,
 * not refunded", and "Paid $X, not refunded" for the rest (card money kept, or another way of paying).
 */
export async function notRefundedLines(orderId: number): Promise<string[]> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return [];
  const left = Math.max(0, o.paidCents - o.refundedCents);
  if (left <= 0) return [];
  const rows = (await db.execute(sql`SELECT method, COALESCE(SUM(amount_cents), 0)::int AS c FROM book_entries WHERE order_id = ${orderId} AND kind = 'income' AND (source = 'auto' OR corrects_id IS NOT NULL) AND method IN ('cash', 'check') GROUP BY method`)).rows as { method: string; c: number }[];
  let rest = left;
  const lines: string[] = [];
  for (const m of ["cash", "check"] as const) {
    const c = Math.min(rest, Math.max(0, Number(rows.find((r) => r.method === m)?.c ?? 0)));
    if (c > 0) lines.push(notRefundedLine(c, m));
    rest -= c;
  }
  if (rest > 0) lines.unshift(notRefundedLine(rest));
  return lines;
}

/**
 * The refund question for an order: each card charge with money not refunded (latest first), its card ending and the
 * amount to start at (all of it; in "edit" mode at most `upToCents`, taken from the latest charge first), plus the
 * "not refunded" lines for the money a card refund cannot give back (cash, check). Null: order not found.
 */
export async function refundOffer(orderId: number, opts: { upToCents?: number } = {}): Promise<RefundOffer | null> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return null;
  const { cardChargesLeft } = await import("@/lib/refunds");
  const charges = ((await cardChargesLeft(o)) ?? []).filter((c) => c.leftCents > 0).reverse();
  let budget = opts.upToCents ?? Number.MAX_SAFE_INTEGER;
  const cards: CardOffer[] = [];
  for (const c of charges) {
    const d = Math.max(0, Math.min(c.leftCents, budget));
    budget -= d;
    cards.push({ ...c, last4: await last4For(c.ref, charges.length === 1 ? o.cardLast4 : null), defaultCents: d });
  }
  const cardCents = cards.reduce((n, c) => n + c.leftCents, 0);
  // the money that is not on a card (cash, check, other): shown, never refunded here
  const all = await notRefundedLines(orderId);
  const nonCard = all.filter((l) => / by (cash|check), /.test(l));
  const other = Math.max(0, o.paidCents - o.refundedCents - cardCents - nonCard.reduce((n, l) => n + Math.round(Number(l.match(/\$([\d.]+)/)?.[1] ?? 0) * 100), 0));
  return { orderId, cards, cardCents, notRefunded: [...(other > 0 ? [notRefundedLine(other)] : []), ...nonCard] };
}

export class CancelRefundError extends Error {}

export type ConfirmResult = { refunded: { ref: string; cents: number; refundId: string | null }[]; failed: { ref: string; cents: number; reason: string }[]; feeCents: number };

/**
 * Confirm: refund each card the amount asked (0 = keep it all), through the existing refund (refundOrder, Owner only at
 * the caller). In "cancel" mode the card money kept (asked less than its full amount, or nothing) is booked once as a
 * cancellation fee: the booking income stays where it is and a pair of entries moves that part from Bookings to
 * Cancellation fee (a "Kept as cancellation fee" refund line that sends no money, and the cancellation fee itself;
 * no sales tax is moved, so tax collected is unchanged). A card whose refund failed books no fee (it is still to decide).
 */
export async function confirmRefundOffer(orderId: number, amounts: { ref: string; cents: number }[], userId: number | null, mode: RefundMode, fetcher?: typeof fetch): Promise<ConfirmResult> {
  const offer = await refundOffer(orderId);
  if (!offer) throw new CancelRefundError("Order not found.");
  const asked = new Map(amounts.map((a) => [a.ref, a.cents]));
  for (const a of amounts) {
    const card = offer.cards.find((c) => c.ref === a.ref);
    if (!card) throw new CancelRefundError("This card payment was not found on the order.");
    if (!Number.isInteger(a.cents) || a.cents < 0) throw new CancelRefundError("Enter an amount to refund.");
    if (a.cents > card.leftCents) throw new CancelRefundError(`At most ${money(card.leftCents)} can be refunded to this card.`);
  }
  if (!amounts.some((a) => a.cents > 0)) throw new CancelRefundError("Enter an amount to refund.");
  const { refundOrder, RefundError } = await import("@/lib/refunds");
  const out: ConfirmResult = { refunded: [], failed: [], feeCents: 0 };
  for (const card of offer.cards) {
    const cents = asked.get(card.ref) ?? 0;
    if (cents <= 0) continue;
    try {
      const r = await refundOrder(orderId, cents, userId, fetcher, { ref: card.ref });
      out.refunded.push({ ref: card.ref, cents, refundId: r?.stripeRefundId ?? null });
      // audit (Dec 1, 2026): this refund in the order's Status History too, with who and when, as the Refund box writes it
      if (r) await (await import("@/lib/refund-anytime")).logRefundInHistory(orderId, r, card.provider, userId, mode === "cancel" ? "order cancelled" : "order changed");
    } catch (e) {
      out.failed.push({ ref: card.ref, cents, reason: e instanceof RefundError ? e.message : e instanceof Error ? e.message : String(e) });
    }
  }
  if (mode === "cancel") {
    const kept = offer.cards.filter((c) => !out.failed.some((f) => f.ref === c.ref)).reduce((n, c) => n + (c.leftCents - (asked.get(c.ref) ?? 0)), 0);
    if (kept > 0) out.feeCents = await bookCancellationFee(orderId, kept, userId);
  }
  await db.insert(schema.auditLog).values({ userId, action: mode === "cancel" ? "order.cancel_refund_confirmed" : "order.edit_refund_confirmed", entityType: "order", entityId: String(orderId), after: { asked: amounts, refunded: out.refunded, failed: out.failed, feeCents: out.feeCents } });
  return out;
}

/** Cancel (no refund): the order stays as it is; the choice is written in the activity log. */
export async function declineRefundOffer(orderId: number, userId: number | null, mode: RefundMode) {
  const offer = await refundOffer(orderId);
  await db.insert(schema.auditLog).values({ userId, action: mode === "cancel" ? "order.cancel_refund_declined" : "order.edit_refund_declined", entityType: "order", entityId: String(orderId), after: { cardCents: offer?.cardCents ?? 0, notRefunded: offer ? await notRefundedLines(orderId) : [] } });
  return offer ? notRefundedLines(orderId) : [];
}

/** The kept card money as a cancellation fee, once per order (a second confirm books nothing more). Returns the fee. */
export async function bookCancellationFee(orderId: number, cents: number, userId: number | null): Promise<number> {
  const ref = `cancel-fee:${orderId}`;
  const { addEntry, firstOpenDate, countyFor, ownerCountyTowns } = await import("@/lib/books");
  const { todayISO } = await import("@/lib/dates");
  const { orderNumber } = await import("@/lib/order-number");
  // Books deep check B-03 (Dec 3, 2026): read before the transaction (it holds the connection): the towns the Owner added
  // (the county was "Orange (check)" for them) and the Books option for the sales tax in a kept fee
  const extraTowns = await ownerCountyTowns();
  const removeTax = (await (await import("@/lib/books-options")).booksOptionNow("booksCancelFeeTax")) === "remove";
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${ref}))`);
    const [done] = await tx.select({ id: schema.bookEntries.id }).from(schema.bookEntries).where(and(eq(schema.bookEntries.ref, ref), eq(schema.bookEntries.kind, "cancellation_fee"))).limit(1);
    if (done) return 0;
    const [o] = await tx.select({ address: schema.orders.deliveryAddress, taxExempt: schema.orders.taxExempt, taxCents: schema.orders.taxCents, totalCents: schema.orders.totalCents }).from(schema.orders).where(eq(schema.orders.id, orderId));
    const date = await firstOpenDate(todayISO(), tx);
    const common = { entryDate: date, amountCents: cents, method: "other", orderId, ref, county: countyFor(o?.address, extraTowns), taxExempt: Boolean(o?.taxExempt), source: "manual" as const };
    const num = orderNumber(orderId);
    // "Take it out" (accountant's OK): the moved money gives back its share of the order's sales tax; the fee has none
    const taxBack = removeTax && o && !o.taxExempt && (o.totalCents ?? 0) > 0 ? Math.min(cents, Math.round((cents * o.taxCents) / (o.totalCents ?? 1))) : 0;
    await addEntry({ ...common, ...(taxBack ? { taxCents: taxBack } : {}), kind: "refund", category: "Kept as cancellation fee", notes: `Order #${num} cancelled: ${money(cents)} of the booking payment was kept as a cancellation fee (no money sent back; moved to Cancellation fee).` }, userId, tx);
    await addEntry({ ...common, kind: "cancellation_fee", category: "Cancellation fee", notes: `Order #${num} cancelled: ${money(cents)} of the card payment kept as a cancellation fee.` }, userId, tx);
    return cents;
  });
}

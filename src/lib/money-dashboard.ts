import { sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Website-First p5 (Books plan B4, N5; Dec 3, 2026): the money dashboard on Bookkeeping, Overview. Books Options,
 * "Money Dashboard": "" (today) not shown; "on": shown. Read only: it only counts.
 *  - Paid in full and partly paid bookings (not cancelled), with the balances still due.
 *  - Money held for future events (received for events after today; a view, the books are not changed).
 *  - Refund requests waiting for the Owner.
 *  - Cash and checks not yet in a bank deposit (when "Track Cash and Checks Until Deposited" is on).
 *  - Card payouts in the last 5 weeks not matched to a bank deposit.
 */
export async function dashboardOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksMoneyDashboard")) === "on";
}

export async function moneyDashboard(today: string) {
  const { balanceDueCents } = await import("@/lib/balance-due");
  const orders = await db
    .select({ id: schema.orders.id, status: schema.orders.status, eventDate: schema.orders.eventDate, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents, paidCents: schema.orders.paidCents, refundDueAgainCents: schema.orders.refundDueAgainCents })
    .from(schema.orders)
    .where(sql`${schema.orders.status} NOT IN ('CANCELLED', 'HOLD_EXPIRED')`);
  let paidFull = 0, paidFullCents = 0, partly = 0, partlyCents = 0, dueCents = 0, heldCents = 0;
  for (const o of orders) {
    const due = balanceDueCents(o);
    if (o.paidCents > 0 && due <= 0) { paidFull++; paidFullCents += o.paidCents; }
    if (o.paidCents > 0 && due > 0) { partly++; partlyCents += o.paidCents; }
    if (due > 0) dueCents += due;
    if (o.paidCents > 0 && o.eventDate && o.eventDate > today) heldCents += o.paidCents;
  }
  const { pendingRefundRequests } = await import("@/lib/refund-requests");
  const waiting = (await pendingRefundRequests()).filter((r) => r.status === "pending");
  const { undeposited, trackDepositsFrom } = await import("@/lib/books-deposits");
  const tracking = !!(await trackDepositsFrom());
  const offline = tracking ? await undeposited() : [];
  const { payoutReconciliation } = await import("@/lib/books-reports");
  const { addDaysISO } = await import("@/lib/jewish-calendar");
  const payouts = (await payoutReconciliation(addDaysISO(today, -35), addDaysISO(today, -3))).filter((p) => !p.matched);
  return {
    paidFull, paidFullCents, partly, partlyCents, dueCents, heldCents,
    refundsWaiting: waiting.length, refundsWaitingCents: waiting.reduce((t, r) => t + r.proposedCents, 0),
    offlineTracking: tracking, offline: offline.length, offlineCents: offline.reduce((t, e) => t + e.amountCents, 0),
    payoutExceptions: payouts.length, payoutExceptionsCents: payouts.reduce((t, p) => t + p.expectedCents, 0),
  };
}

import { and, inArray, isNotNull, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec (Abraham, Dec 3, 2026), 2.2, 5 and 10 (P1-33, P1-34; conflict X2): money received for an event that has
 * not happened yet is a customer deposit held (a liability), not yet earned. Books Options, "Deposits for Future
 * Events" (needs the accountant's OK):
 *  - "" (today): money counts when it is received, as now. Nothing here shows.
 *  - "eventDay": a report of deposits held (money in the books for events after the date) and an earned-by-event-day
 *    view of income next to the received view.
 *  - "eventDone": the same, but money is earned only once the order is marked Delivered or Picked Up.
 * Nothing in the books is changed or moved: the ledger keeps every entry as it was; these are views for the accountant.
 * A held deposit on a cancelled order is flagged (the Owner decides: refund through the Owner's approval, or keep as a
 * cancellation fee).
 */
export type DepositRule = "" | "eventDay" | "eventDone";
const DONE = ["DELIVERED", "PICKED_UP"];
const IN = ["income", "deposit", "cancellation_fee"];

export async function depositRule(): Promise<DepositRule> {
  // a choice that changes how income is counted works only with the accountant's tick (booksOptionNow checks it)
  const v = await (await import("@/lib/books-options")).booksOptionNow("booksDepositRecognition");
  return v === "eventDay" || v === "eventDone" ? v : "";
}

/** Money booked per order up to a date (payments less refunds). */
async function bookedByOrder(asOf: string) {
  const rows = await db
    .select({ orderId: schema.bookEntries.orderId, kind: schema.bookEntries.kind, cents: schema.bookEntries.amountCents, tax: schema.bookEntries.taxCents })
    .from(schema.bookEntries)
    .where(and(isNotNull(schema.bookEntries.orderId), lte(schema.bookEntries.entryDate, asOf), inArray(schema.bookEntries.kind, [...IN, "refund"])));
  const m = new Map<number, number>();
  for (const r of rows) m.set(r.orderId!, (m.get(r.orderId!) ?? 0) + (r.kind === "refund" ? -(r.cents - r.tax) : r.cents - r.tax));
  return m;
}

function earnedBy(o: { eventDate: string; status: string }, asOf: string, rule: DepositRule) {
  if (rule === "eventDone") return DONE.includes(o.status) && o.eventDate <= asOf;
  return o.eventDate <= asOf;
}

/** Deposits held on a date: money in the books (before sales tax) for orders not yet earned that day. */
export async function heldDeposits(asOf: string, rule?: DepositRule) {
  const r = rule ?? (await depositRule());
  if (!r) return null;
  const booked = await bookedByOrder(asOf);
  const ids = [...booked.entries()].filter(([, c]) => c > 0).map(([id]) => id);
  if (!ids.length) return { asOf, rule: r, rows: [], totalCents: 0 };
  const orders = await db
    .select({ id: schema.orders.id, eventDate: schema.orders.eventDate, status: schema.orders.status, customerId: schema.orders.customerId })
    .from(schema.orders)
    .where(inArray(schema.orders.id, ids));
  const names = new Map((await db.select({ id: schema.customers.id, name: schema.customers.name }).from(schema.customers).where(inArray(schema.customers.id, orders.map((o) => o.customerId).filter((x): x is number => x != null)))).map((c) => [c.id, c.name]));
  const rows = orders
    .filter((o) => !earnedBy(o, asOf, r))
    .map((o) => ({
      orderId: o.id,
      customer: o.customerId ? (names.get(o.customerId) ?? null) : null,
      eventDate: o.eventDate,
      status: o.status,
      heldCents: booked.get(o.id) ?? 0,
      flag: o.status === "CANCELLED" ? "Cancelled: the Owner decides (refund with approval, or keep as a cancellation fee)" : r === "eventDone" && o.eventDate <= asOf ? "Event day passed: mark it Delivered or Picked Up" : null,
    }))
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.orderId - b.orderId);
  return { asOf, rule: r, rows, totalCents: rows.reduce((t, x) => t + x.heldCents, 0) };
}

/** Income in the dates two ways: as received (the books today) and as earned (held at the start + received - held at the end). */
export async function earnedView(from: string, to: string) {
  const r = await depositRule();
  if (!r) return null;
  const { addDaysISO } = await import("@/lib/jewish-calendar");
  const { entriesBetween } = await import("@/lib/books-reports");
  const received = (await entriesBetween(from, to)).reduce((t, e) => t + (IN.includes(e.kind) ? e.amountCents - e.taxCents : e.kind === "refund" ? -(e.amountCents - e.taxCents) : 0), 0);
  const start = (await heldDeposits(addDaysISO(from, -1), r))!.totalCents;
  const end = (await heldDeposits(to, r))!.totalCents;
  return { from, to, rule: r, receivedCents: received, heldAtStartCents: start, heldAtEndCents: end, earnedCents: received + start - end };
}

import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Website-First p8 to p9 (Books plan B9, N14; Dec 3, 2026): the reports the document names that Books did not have yet:
 * repeat customers, quote conversion and item utilization. (Sales, balances, tax, reconciliation, expenses and profit
 * per item exist already.) Books Options, "Business Reports": "" (today) not shown; "on": Bookkeeping, Reports shows
 * them for the dates chosen. Read only.
 *  - Repeat customers: customers with a booking whose event is in the dates (not cancelled or expired), and how many
 *    of them had booked before; the money paid by each group.
 *  - Quote conversion: bookings made in the dates that became bookings (confirmed, delivered or picked up, or paid)
 *    against holds that ran out or were cancelled unpaid; and Books quotes made in the dates turned into invoices.
 *    Lost quotes are never counted as sales.
 *  - Item utilization: per item, the unit-days rented in the dates against the unit-days it could have been rented
 *    (its units, or its quantity when it has no units, times the days).
 */
const LIVE = ["CONFIRMED", "DELIVERED", "PICKED_UP"];
const DEAD = ["CANCELLED", "HOLD_EXPIRED"];
const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);

export async function businessReportsOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksBusinessReports")) === "on";
}

export async function repeatCustomers(from: string, to: string) {
  const inRange = await db
    .select({ id: schema.orders.id, customerId: schema.orders.customerId, paid: schema.orders.paidCents, refunded: schema.orders.refundedCents })
    .from(schema.orders)
    .where(and(gte(schema.orders.eventDate, from), lte(schema.orders.eventDate, to), sql`${schema.orders.status} NOT IN ('CANCELLED', 'HOLD_EXPIRED')`, sql`${schema.orders.customerId} IS NOT NULL`));
  const ids = [...new Set(inRange.map((o) => o.customerId!))];
  const before = ids.length
    ? new Set((await db.selectDistinct({ c: schema.orders.customerId }).from(schema.orders).where(and(inArray(schema.orders.customerId, ids), sql`${schema.orders.eventDate} < ${from}`, sql`${schema.orders.status} NOT IN ('CANCELLED', 'HOLD_EXPIRED')`))).map((r) => r.c!))
    : new Set<number>();
  // two or more bookings in the dates also make a repeat customer
  const count = new Map<number, number>();
  for (const o of inRange) count.set(o.customerId!, (count.get(o.customerId!) ?? 0) + 1);
  const repeat = new Set(ids.filter((c) => before.has(c) || (count.get(c) ?? 0) > 1));
  const paid = (set: (c: number) => boolean) => inRange.filter((o) => set(o.customerId!)).reduce((t, o) => t + Math.max(0, o.paid - o.refunded), 0);
  return {
    customers: ids.length,
    repeat: repeat.size,
    newCustomers: ids.length - repeat.size,
    ratePct: ids.length ? Math.round((repeat.size / ids.length) * 1000) / 10 : 0,
    repeatPaidCents: paid((c) => repeat.has(c)),
    newPaidCents: paid((c) => !repeat.has(c)),
  };
}

export async function quoteConversion(from: string, to: string) {
  const nyDay = (col: unknown) => sql`(${col} AT TIME ZONE 'America/New_York')::date BETWEEN ${from} AND ${to}`;
  const made = await db
    .select({ status: schema.orders.status, paid: schema.orders.paidCents, total: schema.orders.totalCents })
    .from(schema.orders)
    .where(nyDay(schema.orders.createdAt));
  const won = made.filter((o) => LIVE.includes(o.status) || (o.paid > 0 && !DEAD.includes(o.status)));
  const lost = made.filter((o) => DEAD.includes(o.status) && o.paid <= 0);
  const open = made.length - won.length - lost.length;
  const quotes = await db.select({ id: schema.bookInvoices.id }).from(schema.bookInvoices).where(and(eq(schema.bookInvoices.kind, "quote"), nyDay(schema.bookInvoices.createdAt)));
  const turned = quotes.length
    ? new Set((await db.select({ q: schema.bookInvoices.relatedInvoiceId }).from(schema.bookInvoices).where(and(eq(schema.bookInvoices.kind, "invoice"), inArray(schema.bookInvoices.relatedInvoiceId, quotes.map((q) => q.id))))).map((r) => r.q!)).size
    : 0;
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  return {
    bookingsMade: made.length, booked: won.length, lost: lost.length, stillOpen: open,
    bookedPct: pct(won.length, won.length + lost.length),
    bookedValueCents: won.reduce((t, o) => t + (o.total ?? 0), 0),
    quotes: quotes.length, quotesTurned: turned, quotesPct: pct(turned, quotes.length),
  };
}

export async function itemUtilization(from: string, to: string) {
  const span = days(from, to) + 1;
  const products = await db.select({ id: schema.products.id, name: schema.products.name, quantity: schema.products.quantity }).from(schema.products);
  const units = await db.select({ productId: schema.equipmentUnits.productId }).from(schema.equipmentUnits);
  const unitCount = new Map<number, number>();
  for (const u of units) unitCount.set(u.productId, (unitCount.get(u.productId) ?? 0) + 1);
  const lines = await db
    .select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty, eventDate: schema.orders.eventDate, pickupDate: schema.orders.pickupDate })
    .from(schema.orderItems)
    .innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId))
    .where(and(lte(schema.orders.eventDate, to), gte(schema.orders.pickupDate, from), sql`${schema.orders.status} NOT IN ('CANCELLED', 'HOLD_EXPIRED')`));
  const used = new Map<number, number>();
  for (const l of lines) {
    // rental days: the event day up to the day before pickup (at least the event day), inside the dates
    const start = l.eventDate < from ? from : l.eventDate;
    const lastDay = l.pickupDate > l.eventDate ? new Date(Date.parse(`${l.pickupDate}T12:00:00Z`) - DAY).toISOString().slice(0, 10) : l.eventDate;
    const end = lastDay > to ? to : lastDay;
    const d = end >= start ? days(start, end) + 1 : 0;
    used.set(l.productId, (used.get(l.productId) ?? 0) + d * l.qty);
  }
  return products
    .map((p) => {
      const count = unitCount.get(p.id) ?? p.quantity ?? 0;
      const possible = count * span;
      const rented = used.get(p.id) ?? 0;
      return { productId: p.id, name: p.name, units: count, rentedUnitDays: rented, possibleUnitDays: possible, pct: possible ? Math.round((rented / possible) * 1000) / 10 : 0 };
    })
    .filter((r) => r.units > 0 || r.rentedUnitDays > 0)
    .sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name));
}

import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { balanceDueCents } from "@/lib/balance-due";

/**
 * Complete Rental System, Appendix A (Books plan, later phase; Dec 3, 2026): reports for the Owner, each behind its
 * own Books Options switch, Off to start, read only. Cancelled and expired bookings are left out; "paid" is after
 * refunds. Admin only (these never reach the website).
 *  - Customers (A754): bookings, paid and average order per customer.
 *  - Top towns (A755): bookings and paid per town.
 *  - Sales by staff (A757, A381): who placed each booking (phone line, website, or the staff member).
 *  - Items rented and least rented (A746, A747, A749): times and quantity rented per item, including items not rented.
 *  - Money expected (A761, A762): balances still due by event date, and the next three months booked ahead.
 *  - Overpaid bookings (A766): paid more than the total.
 */
export const MORE_REPORTS = {
  booksRptCustomers: "Customers",
  booksRptTowns: "Top Towns",
  booksRptStaff: "Sales by Staff",
  booksRptItems: "Items Rented",
  booksRptExpected: "Money Expected",
  booksRptOverpaid: "Overpaid Bookings",
} as const;
export type MoreReportKey = keyof typeof MORE_REPORTS;

export async function moreReportOn(key: MoreReportKey): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow(key)) === "on";
}

const NOT_DEAD = sql`${schema.orders.status} NOT IN ('CANCELLED', 'HOLD_EXPIRED')`;
const net = (o: { paidCents: number; refundedCents: number }) => Math.max(0, o.paidCents - o.refundedCents);

async function ordersIn(from: string, to: string) {
  return db
    .select({ id: schema.orders.id, customerId: schema.orders.customerId, eventDate: schema.orders.eventDate, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents, paidCents: schema.orders.paidCents, refundedCents: schema.orders.refundedCents, refundDueAgainCents: schema.orders.refundDueAgainCents, channel: schema.orders.channel, createdByName: schema.orders.createdByName, createdByRole: schema.orders.createdByRole, deliveryZone: schema.orders.deliveryZone, deliveryAddress: schema.orders.deliveryAddress })
    .from(schema.orders)
    .where(and(gte(schema.orders.eventDate, from), lte(schema.orders.eventDate, to), NOT_DEAD));
}

export async function customersReport(from: string, to: string) {
  const os = await ordersIn(from, to);
  const ids = [...new Set(os.map((o) => o.customerId).filter((x): x is number => x != null))];
  const names = new Map(ids.length ? (await db.select({ id: schema.customers.id, name: schema.customers.name }).from(schema.customers).where(inArray(schema.customers.id, ids))).map((c) => [c.id, c.name]) : []);
  const m = new Map<number | null, { customer: string; bookings: number; paidCents: number; totalCents: number; lastEvent: string }>();
  for (const o of os) {
    const k = o.customerId ?? null;
    const r = m.get(k) ?? { customer: k == null ? "No customer record" : (names.get(k) ?? ""), bookings: 0, paidCents: 0, totalCents: 0, lastEvent: "" };
    r.bookings++;
    r.paidCents += net(o);
    r.totalCents += o.totalCents ?? o.subtotalCents;
    if (o.eventDate > r.lastEvent) r.lastEvent = o.eventDate;
    m.set(k, r);
  }
  return [...m.values()].map((r) => ({ ...r, averageCents: Math.round(r.totalCents / r.bookings) })).sort((a, b) => b.paidCents - a.paidCents || a.customer.localeCompare(b.customer));
}

/** The town: the delivery zone, or the part of the address before the state ("..., Monroe, NY 10950" -> Monroe). */
export function townOf(o: { deliveryZone: string | null; deliveryAddress: string | null }): string {
  if (o.deliveryZone?.trim()) return o.deliveryZone.trim();
  const parts = (o.deliveryAddress ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const st = parts.findIndex((p) => /^(NY|New York)\b/i.test(p));
  if (st > 0) return parts[st - 1];
  return parts.length >= 2 ? parts[parts.length - 1].replace(/\s+NY.*$/i, "") : "Not given";
}

export async function townsReport(from: string, to: string) {
  const m = new Map<string, { town: string; bookings: number; paidCents: number }>();
  for (const o of await ordersIn(from, to)) {
    const t = townOf(o);
    const r = m.get(t) ?? { town: t, bookings: 0, paidCents: 0 };
    r.bookings++;
    r.paidCents += net(o);
    m.set(t, r);
  }
  return [...m.values()].sort((a, b) => b.bookings - a.bookings || b.paidCents - a.paidCents || a.town.localeCompare(b.town));
}

export async function staffReport(from: string, to: string) {
  const m = new Map<string, { placedBy: string; bookings: number; totalCents: number; paidCents: number }>();
  for (const o of await ordersIn(from, to)) {
    const who = o.createdByName?.trim() || (o.channel === "PHONE" ? "Phone line" : o.channel === "WEB" ? "Website" : "Staff (name not recorded)");
    const r = m.get(who) ?? { placedBy: who, bookings: 0, totalCents: 0, paidCents: 0 };
    r.bookings++;
    r.totalCents += o.totalCents ?? o.subtotalCents;
    r.paidCents += net(o);
    m.set(who, r);
  }
  return [...m.values()].sort((a, b) => b.totalCents - a.totalCents || a.placedBy.localeCompare(b.placedBy));
}

export async function itemsRentedReport(from: string, to: string) {
  const products = await db.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(eq(schema.products.active, true));
  const lines = await db
    .select({ productId: schema.orderItems.productId, orderId: schema.orderItems.orderId, qty: schema.orderItems.qty, unit: schema.orderItems.unitPriceCents })
    .from(schema.orderItems)
    .innerJoin(schema.orders, eq(schema.orders.id, schema.orderItems.orderId))
    .where(and(gte(schema.orders.eventDate, from), lte(schema.orders.eventDate, to), NOT_DEAD));
  const m = new Map(products.map((p) => [p.id, { name: p.name, bookings: new Set<number>(), qty: 0, listCents: 0 }]));
  for (const l of lines) {
    const r = m.get(l.productId);
    if (!r) continue;
    r.bookings.add(l.orderId);
    r.qty += l.qty;
    r.listCents += l.qty * l.unit;
  }
  return [...m.values()].map((r) => ({ name: r.name, bookings: r.bookings.size, qty: r.qty, listCents: r.listCents })).sort((a, b) => b.bookings - a.bookings || b.qty - a.qty || a.name.localeCompare(b.name));
}

export async function moneyExpected(today: string) {
  const { addDaysISO } = await import("@/lib/jewish-calendar");
  const until = addDaysISO(today, 92);
  const os = await db
    .select({ eventDate: schema.orders.eventDate, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents, paidCents: schema.orders.paidCents, refundDueAgainCents: schema.orders.refundDueAgainCents })
    .from(schema.orders)
    .where(and(gte(schema.orders.eventDate, today), lte(schema.orders.eventDate, until), sql`${schema.orders.status} IN ('CONFIRMED', 'PENDING_PAYMENT', 'ON_HOLD', 'NEEDS_ATTENTION')`));
  const byDay = new Map<string, { day: string; bookings: number; dueCents: number }>();
  const byMonth = new Map<string, { month: string; bookings: number; bookedCents: number; paidCents: number; dueCents: number }>();
  for (const o of os) {
    const due = Math.max(0, balanceDueCents(o));
    if (due > 0) {
      const d = byDay.get(o.eventDate) ?? { day: o.eventDate, bookings: 0, dueCents: 0 };
      d.bookings++;
      d.dueCents += due;
      byDay.set(o.eventDate, d);
    }
    const k = o.eventDate.slice(0, 7);
    const mo = byMonth.get(k) ?? { month: k, bookings: 0, bookedCents: 0, paidCents: 0, dueCents: 0 };
    mo.bookings++;
    mo.bookedCents += o.totalCents ?? o.subtotalCents;
    mo.paidCents += o.paidCents;
    mo.dueCents += due;
    byMonth.set(k, mo);
  }
  return { byDay: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)), byMonth: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)) };
}

export async function overpaidReport() {
  const os = await db
    .select({ id: schema.orders.id, eventDate: schema.orders.eventDate, status: schema.orders.status, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents, paidCents: schema.orders.paidCents, refundedCents: schema.orders.refundedCents, refundDueAgainCents: schema.orders.refundDueAgainCents })
    .from(schema.orders)
    .where(sql`${schema.orders.paidCents} > 0`);
  return os
    .map((o) => ({ orderId: o.id, eventDate: o.eventDate, status: o.status, totalCents: o.totalCents ?? o.subtotalCents, keptCents: o.paidCents - o.refundedCents, overCents: o.paidCents - o.refundedCents - ((o.totalCents ?? o.subtotalCents) + (o.refundDueAgainCents ?? 0)) }))
    .filter((o) => o.overCents > 0)
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.orderId - b.orderId);
}

import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDaysISO, kinds, localISO } from "@/lib/jewish-calendar";
import { BooksError } from "@/lib/books";
import { todayISO } from "@/lib/dates";

/**
 * Books deep check BK-09 (Dec 3, 2026): are all orders in the books? Books Options, "Orders Missing From the Books":
 *  - "" (today): no check.
 *  - "report": Reports, Orders Missing From the Books, for the last 3 weeks, 5 weeks, since the opening date or any
 *    dates; read only.
 *  - "weekly": the report, and the same list by email to the Owner once a week (Sunday; held on Shabbos and Yom Tov).
 *  - "button": the report, with an Add to Books button for each order (Owner only; nothing is booked without the click).
 *  - "weeklyButton": both.
 * An order is missing when the money on it (paid) is not the money booked for it (payments less refunds). Cancelled
 * and expired holds, and test customers, are left out.
 */
export const MISSING_PERIODS = { "3w": "Last 3 Weeks", "5w": "Last 5 Weeks", opening: "Since the Opening Date", custom: "Dates I Choose" } as const;
export type MissingPeriod = keyof typeof MISSING_PERIODS;
const LOG = "books.missing_orders_email";

export async function missingOrdersMode(): Promise<{ report: boolean; weekly: boolean; button: boolean }> {
  const v = await (await import("@/lib/books-options")).booksOptionNow("booksMissingOrders");
  return { report: Boolean(v), weekly: v === "weekly" || v === "weeklyButton", button: v === "button" || v === "weeklyButton" };
}

export async function missingPeriodRange(p: string, today = todayISO(), custom?: { from?: string; to?: string }): Promise<{ from: string; to: string }> {
  if (p === "3w") return { from: addDaysISO(today, -21), to: today };
  if (p === "custom" && custom?.from && custom?.to && /^\d{4}-\d{2}-\d{2}$/.test(custom.from) && /^\d{4}-\d{2}-\d{2}$/.test(custom.to)) return { from: custom.from, to: custom.to };
  if (p === "opening") {
    const { getSettings } = await import("@/lib/settings");
    const d = String((await getSettings()).bookOpeningDate ?? "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return { from: d, to: today };
  }
  return { from: addDaysISO(today, -35), to: today };
}

/** Orders made in the dates (New York time) whose money is not all in the books. Read only. */
export async function missingOrders(from: string, to: string) {
  const start = new Date(`${from}T00:00:00-05:00`);
  const end = new Date(new Date(`${to}T00:00:00-05:00`).getTime() + 2 * 86_400_000);
  const orders = (
    await db
      .select({ id: schema.orders.id, status: schema.orders.status, createdAt: schema.orders.createdAt, eventDate: schema.orders.eventDate, paidCents: schema.orders.paidCents, paymentMethod: schema.orders.paymentMethod, customer: schema.customers.name, isTest: schema.customers.isTest })
      .from(schema.orders)
      .leftJoin(schema.customers, eq(schema.customers.id, schema.orders.customerId))
      .where(and(gte(schema.orders.createdAt, new Date(start.getTime() - 86_400_000)), lt(schema.orders.createdAt, end), sql`${schema.orders.status} NOT IN ('CANCELLED', 'HOLD_EXPIRED')`))
  ).filter((o) => !o.isTest && localISO(o.createdAt) >= from && localISO(o.createdAt) <= to);
  if (!orders.length) return [];
  const booked = new Map<number, number>();
  for (const r of await db
    .select({ orderId: schema.bookEntries.orderId, cents: sql<number>`coalesce(sum(CASE WHEN ${schema.bookEntries.kind} = 'refund' THEN -${schema.bookEntries.amountCents} ELSE ${schema.bookEntries.amountCents} END), 0)::int` })
    .from(schema.bookEntries)
    .where(and(inArray(schema.bookEntries.orderId, orders.map((o) => o.id)), inArray(schema.bookEntries.kind, ["income", "deposit", "cancellation_fee", "refund"])))
    .groupBy(schema.bookEntries.orderId))
    booked.set(r.orderId!, Number(r.cents));
  return orders
    .map((o) => ({ orderId: o.id, made: localISO(o.createdAt), eventDate: o.eventDate, customer: o.customer, method: o.paymentMethod, paidCents: o.paidCents, bookedCents: booked.get(o.id) ?? 0, missingCents: o.paidCents - (booked.get(o.id) ?? 0) }))
    .filter((o) => o.missingCents !== 0)
    .sort((a, b) => a.made.localeCompare(b.made) || a.orderId - b.orderId);
}

/** (d) Owner only, after the Owner's click: books the money missing on one order (once; never more than is missing). */
export async function addMissingOrderToBooks(orderId: number, userId: number | null, role: string | null | undefined) {
  if (role !== "owner") throw new BooksError("Only the Owner can add a missing order to the books.");
  if (!(await missingOrdersMode()).button) throw new BooksError("Add to Books is off (Books Options, Orders Missing From the Books).");
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
  if (!o) throw new BooksError("Order not found.");
  const day = localISO(o.createdAt);
  const row = (await missingOrders(day, day)).find((r) => r.orderId === orderId);
  if (!row || row.missingCents <= 0) throw new BooksError("Nothing is missing on this order.");
  const { recordBookingPayment } = await import("@/lib/books");
  const METHODS = ["cash", "check", "zelle", "card", "sola", "stripe", "bank", "sola_phonepay"];
  const method = METHODS.includes(String(o.paymentMethod)) ? String(o.paymentMethod) : "other";
  await recordBookingPayment(orderId, row.missingCents, method, `missing:${orderId}:${o.paidCents}`, todayISO(), { userId, notes: "Added from Orders Missing From the Books" });
  await db.insert(schema.auditLog).values({ userId, action: "books.missing_order_added", entityType: "order", entityId: String(orderId), after: { cents: row.missingCents, method } });
  return row.missingCents;
}

/** (c) The weekly email (Sunday, or the first day after Shabbos or Yom Tov), once a week. */
export async function weeklyMissingOrdersEmail(now = new Date()): Promise<{ sent: boolean; count?: number; held?: true; off?: true }> {
  if (!(await missingOrdersMode()).weekly) return { sent: false, off: true };
  const today = localISO(now);
  const k = kinds(today).kinds;
  // Books audit (Dec 4, 2026): also held from candle lighting (a run on a Friday evening or a Yom Tov eve)
  if (k.has("shabbos") || k.has("yomtov") || (await import("@/lib/jewish-calendar")).bookingLock(now).locked) return { sent: false, held: true };
  // the week starts Sunday; sent on the first day of the week that is not Shabbos or Yom Tov
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const weekOf = addDaysISO(today, -dow);
  const [last] = await db.select({ day: schema.auditLog.entityId }).from(schema.auditLog).where(eq(schema.auditLog.action, LOG)).orderBy(desc(schema.auditLog.entityId)).limit(1);
  if (last?.day && last.day >= weekOf) return { sent: false };
  const { from, to } = await missingPeriodRange("5w", addDaysISO(today, -1));
  const rows = await missingOrders(from, to);
  const { config } = await import("@/lib/config");
  const toAddr = config.adminEmail();
  if (!toAddr) return { sent: false };
  const { orderNumber } = await import("@/lib/order-number");
  const { formatMoney } = await import("@/lib/money");
  const body = rows.length
    ? [`Orders from ${from} to ${to} whose money is not all in the books:`, "", ...rows.map((r) => `Order number ${orderNumber(r.orderId)}: paid ${formatMoney(r.paidCents)}, in the books ${formatMoney(r.bookedCents)}`), "", `${config.baseUrl()}/admin/bookkeeping?tab=reports`].join("\n")
    : `Every order from ${from} to ${to} is in the books.`;
  const { sendEmail } = await import("@/lib/notify");
  const r = await sendEmail(toAddr, "Hup Up Attractions: orders missing from the books", body);
  if (!r.sent) return { sent: false };
  await db.insert(schema.auditLog).values({ action: LOG, entityType: "books", entityId: weekOf, after: { count: rows.length } });
  return { sent: true, count: rows.length };
}

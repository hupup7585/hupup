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

/** A762: the window Money Expected looks at. "" (today): the next 92 days; "thisQuarter": from today to the end of this
 *  calendar quarter; "nextQuarter": the whole next calendar quarter. */
export function expectedWindow(today: string, choice: string, addDaysISO: (d: string, n: number) => string): { from: string; to: string } {
  const y = Number(today.slice(0, 4));
  const q = Math.floor((Number(today.slice(5, 7)) - 1) / 3); // 0 to 3
  const end = (yy: number, qq: number) => `${yy}-${String(qq * 3 + 3).padStart(2, "0")}-${["31", "30", "30", "31"][qq]}`;
  if (choice === "thisQuarter") return { from: today, to: end(y, q) };
  if (choice === "nextQuarter") {
    const [ny, nq] = q === 3 ? [y + 1, 0] : [y, q + 1];
    return { from: `${ny}-${String(nq * 3 + 1).padStart(2, "0")}-01`, to: end(ny, nq) };
  }
  return { from: today, to: addDaysISO(today, 92) };
}

export async function moneyExpected(today: string) {
  const { addDaysISO } = await import("@/lib/jewish-calendar");
  const w = expectedWindow(today, await (await import("@/lib/books-options")).booksOptionNow("booksExpectedWindow"), addDaysISO);
  const until = w.to;
  today = w.from;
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
    .map((o) => ({ orderId: o.id, eventDate: o.eventDate, status: o.status, totalCents: o.totalCents ?? o.subtotalCents, keptCents: o.paidCents - o.refundedCents, overCents: o.paidCents - o.refundedCents - (o.totalCents ?? o.subtotalCents) })) // Admin audit (Dec 3, 2026): a refund added back to the balance was counted twice (it is already out of the money kept); same as creditOwedCents
    .filter((o) => o.overCents > 0)
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.orderId - b.orderId);
}

/* ---- second batch (Dec 3, 2026): overdue balances (A743), delivery fees and tips (A758), year against year (A745) ---- */
export const MORE_REPORTS_2 = {
  booksRptOverdue: "Overdue Balances",
  booksRptFeesTips: "Delivery Fees and Tips",
  booksRptYearCompare: "Year Against Year",
} as const;
export type MoreReport2Key = keyof typeof MORE_REPORTS_2;
export async function moreReport2On(key: MoreReport2Key): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow(key)) === "on";
}

const DAY_MS = 86_400_000;

/** Booked orders whose event day has passed with money still due, oldest first, with the days since the event. */
export async function overdueReport(today: string) {
  const { moneyToCollect } = await import("@/lib/books-reports");
  return (await moneyToCollect()).rows
    .filter((r) => !r.onHold && r.eventDate && String(r.eventDate) < today)
    .map((r) => ({ orderId: r.orderId, customer: r.customer, eventDate: String(r.eventDate), status: r.status, dueCents: r.dueCents, daysLate: Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${r.eventDate}T12:00:00Z`)) / DAY_MS) }))
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.orderId - b.orderId);
}

const IN_KINDS = ["income", "deposit", "cancellation_fee"];

/** Delivery fees and tips in the books per month (money in less refunds). */
export async function feesTipsReport(from: string, to: string) {
  const { entriesBetween } = await import("@/lib/books-reports");
  const m = new Map<string, { month: string; deliveryCents: number; tipCents: number }>();
  for (const e of await entriesBetween(from, to)) {
    const sign = IN_KINDS.includes(e.kind) ? 1 : e.kind === "refund" ? -1 : 0;
    if (!sign) continue;
    const k = e.entryDate.slice(0, 7);
    const r = m.get(k) ?? { month: k, deliveryCents: 0, tipCents: 0 };
    r.deliveryCents += sign * (e.deliveryCents ?? 0);
    r.tipCents += sign * (e.tipCents ?? 0);
    m.set(k, r);
  }
  return [...m.values()].filter((r) => r.deliveryCents || r.tipCents).sort((a, b) => a.month.localeCompare(b.month));
}

/** Income before sales tax per month, this year against last year (money in less refunds). */
export async function yearCompare(year: number) {
  const { entriesBetween } = await import("@/lib/books-reports");
  const sum = async (y: number) => {
    const out = Array.from({ length: 12 }, () => 0);
    for (const e of await entriesBetween(`${y}-01-01`, `${y}-12-31`)) {
      const sign = IN_KINDS.includes(e.kind) ? 1 : e.kind === "refund" ? -1 : 0;
      if (sign) out[Number(e.entryDate.slice(5, 7)) - 1] += sign * (e.amountCents - e.taxCents);
    }
    return out;
  };
  const [now, before] = await Promise.all([sum(year), sum(year - 1)]);
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return {
    year,
    rows: MONTHS.map((month, i) => ({ month, thisYearCents: now[i], lastYearCents: before[i], changeCents: now[i] - before[i] })),
    thisYearCents: now.reduce((a, b) => a + b, 0),
    lastYearCents: before.reduce((a, b) => a + b, 0),
  };
}

/* ---- job costing per event (A773; Books plan N54; Dec 3, 2026) ---- */
export async function jobCostOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksRptJobCost")) === "on";
}

/**
 * Profit per event: for each booking with its event in the dates (not cancelled or expired), the money in the books
 * for it (income less refunds, before sales tax and tips), the expenses, contractor pay and card fees entered with its
 * booking number, and what is left. Only costs entered with the booking number count; nothing is guessed or spread.
 */
export async function jobCostReport(from: string, to: string) {
  const os = await db
    .select({ id: schema.orders.id, eventDate: schema.orders.eventDate, customerId: schema.orders.customerId })
    .from(schema.orders)
    .where(and(gte(schema.orders.eventDate, from), lte(schema.orders.eventDate, to), NOT_DEAD));
  if (!os.length) return { rows: [], incomeCents: 0, costCents: 0, profitCents: 0 };
  const ids = os.map((o) => o.id);
  const entries = await db.select().from(schema.bookEntries).where(inArray(schema.bookEntries.orderId, ids));
  const names = new Map((await db.select({ id: schema.customers.id, name: schema.customers.name }).from(schema.customers).where(inArray(schema.customers.id, os.map((o) => o.customerId).filter((x): x is number => x != null).concat([-1])))).map((c) => [c.id, c.name]));
  const rows = os
    .map((o) => {
      let incomeCents = 0, expenseCents = 0, contractorCents = 0, feeCents = 0;
      for (const e of entries.filter((x) => x.orderId === o.id)) {
        const before = e.amountCents - e.taxCents - (e.tipCents ?? 0);
        if (IN_KINDS.includes(e.kind)) incomeCents += before;
        else if (e.kind === "refund") incomeCents -= before;
        else if (e.kind === "expense") expenseCents += e.amountCents;
        else if (e.kind === "contractor") contractorCents += e.amountCents;
        else if (e.kind === "processor_fee") feeCents += e.amountCents;
      }
      const costCents = expenseCents + contractorCents + feeCents;
      return { orderId: o.id, eventDate: o.eventDate, customer: o.customerId ? (names.get(o.customerId) ?? "") : "", incomeCents, expenseCents, contractorCents, feeCents, profitCents: incomeCents - costCents };
    })
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.orderId - b.orderId);
  const incomeCents = rows.reduce((t, r) => t + r.incomeCents, 0);
  const costCents = rows.reduce((t, r) => t + r.expenseCents + r.contractorCents + r.feeCents, 0);
  return { rows, incomeCents, costCents, profitCents: incomeCents - costCents };
}

/* ---- third batch (Dec 3, 2026): KPIs over time (A753, C16; N24, N38) and phone and text costs (A785, A54; N61) ---- */
export const MORE_REPORTS_3 = { booksRptKpi: "Business KPIs by Month", booksRptTelecom: "Phone and Text Costs" } as const;
export type MoreReport3Key = keyof typeof MORE_REPORTS_3;
export async function moreReport3On(key: MoreReport3Key): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow(key)) === "on";
}

/** Per month of event: bookings (not cancelled or expired), booked total, average order, new and repeat customers. */
export async function kpiByMonth(from: string, to: string) {
  const os = await db
    .select({ id: schema.orders.id, customerId: schema.orders.customerId, eventDate: schema.orders.eventDate, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents })
    .from(schema.orders)
    .where(and(lte(schema.orders.eventDate, to), NOT_DEAD))
    .orderBy(schema.orders.eventDate, schema.orders.id);
  const seen = new Set<number>();
  const m = new Map<string, { month: string; bookings: number; bookedCents: number; newCustomers: number; repeatBookings: number }>();
  for (const o of os) {
    if (o.eventDate >= from) {
      const k = o.eventDate.slice(0, 7);
      const r = m.get(k) ?? { month: k, bookings: 0, bookedCents: 0, newCustomers: 0, repeatBookings: 0 };
      r.bookings++;
      r.bookedCents += o.totalCents ?? o.subtotalCents;
      if (o.customerId != null) {
        if (seen.has(o.customerId)) r.repeatBookings++;
        else r.newCustomers++;
      }
      m.set(k, r);
    }
    if (o.customerId != null) seen.add(o.customerId);
  }
  return [...m.values()].map((r) => ({ ...r, averageCents: r.bookings ? Math.round(r.bookedCents / r.bookings) : 0 })).sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Phone and text costs per month: the expenses entered in a phone or telecom category (its name has "phone" or
 * "telecom"), with the tax on them (telecom taxes and fees typed in from the bill). Q11 (built, Abraham's choice): Books
 * Options "Phone and Text Costs From Twilio" also reads Twilio's own usage report (twilioUsage below).
 */
export async function telecomCosts(from: string, to: string) {
  const { entriesBetween } = await import("@/lib/books-reports");
  const m = new Map<string, { month: string; costCents: number; taxCents: number; bills: number }>();
  for (const e of await entriesBetween(from, to)) {
    if (e.kind !== "expense" || !/phone|telecom/i.test(e.category ?? "")) continue;
    const k = e.entryDate.slice(0, 7);
    const r = m.get(k) ?? { month: k, costCents: 0, taxCents: 0, bills: 0 };
    r.costCents += e.amountCents;
    r.taxCents += e.taxCents;
    r.bills++;
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Q11 (built, Abraham's choice): Books Options "Phone and Text Costs From Twilio". Empty (today): only the bills typed in
 * as expenses. "also": the Phone and Text Costs card also reads Twilio's monthly usage report (calls, texts, phone
 * numbers and the total), read only: a free look at the account's usage records, nothing is bought, changed or paid.
 * null when Twilio is not set up or does not answer (the typed-in bills still show).
 */
export async function twilioUsageOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksTelecomTwilio")) === "also";
}

const TWILIO_CATS: Record<string, "callsCents" | "textsCents" | "numbersCents" | "totalCents"> = { calls: "callsCents", sms: "textsCents", mms: "textsCents", phonenumbers: "numbersCents", totalprice: "totalCents" };

export async function twilioUsage(from: string, to: string, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env) {
  const sid = env.TWILIO_ACCOUNT_SID;
  const tok = env.TWILIO_AUTH_TOKEN;
  if (!sid || !tok) return null;
  const m = new Map<string, { month: string; callsCents: number; textsCents: number; numbersCents: number; totalCents: number }>();
  try {
    for (const cat of Object.keys(TWILIO_CATS)) {
      const res = await fetcher(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Usage/Records/Monthly.json?Category=${cat}&StartDate=${from}&EndDate=${to}&PageSize=100`, {
        headers: { authorization: `Basic ${Buffer.from(`${sid}:${tok}`).toString("base64")}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const j = (await res.json().catch(() => ({}))) as { usage_records?: { category?: string; start_date?: string; price?: string | number | null }[] };
      for (const r of j.usage_records ?? []) {
        const month = String(r.start_date ?? "").slice(0, 7);
        if (!/^\d{4}-\d{2}$/.test(month)) continue;
        const cents = Math.round(Math.abs(Number(r.price ?? 0)) * 100);
        if (!Number.isFinite(cents)) continue;
        const row = m.get(month) ?? { month, callsCents: 0, textsCents: 0, numbersCents: 0, totalCents: 0 };
        row[TWILIO_CATS[cat]] += cents;
        m.set(month, row);
      }
    }
  } catch {
    return null;
  }
  return [...m.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * Y3 (built, Abraham's choice): Books Options "Pay Report". Empty (today): no such report. "on": a report for the Owner
 * only of what was paid to staff and contractors, by person and month, from the entries already in the books (contractor
 * payments, and expenses in a payroll, wage or labor category). A report only: it never pays anyone, and time tracking
 * never becomes pay by itself. Commissions are not counted (none are set anywhere).
 */
export async function payReportOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksRptPay")) === "on";
}

export async function payReport(from: string, to: string) {
  const { entriesBetween } = await import("@/lib/books-reports");
  const m = new Map<string, { person: string; month: string; contractorCents: number; wagesCents: number; payments: number }>();
  for (const e of await entriesBetween(from, to)) {
    const wage = e.kind === "expense" && /payroll|wage|labor/i.test(e.category ?? "");
    if (e.kind !== "contractor" && !wage) continue;
    const person = (e.personName || e.party || "").trim().replace(/\s+/g, " ") || "Unnamed";
    const month = e.entryDate.slice(0, 7);
    const k = `${person.toLowerCase()}|${month}`;
    const r = m.get(k) ?? { person, month, contractorCents: 0, wagesCents: 0, payments: 0 };
    if (wage) r.wagesCents += e.amountCents;
    else r.contractorCents += e.amountCents;
    r.payments++;
    m.set(k, r);
  }
  return [...m.values()].map((r) => ({ ...r, totalCents: r.contractorCents + r.wagesCents })).sort((a, b) => a.month.localeCompare(b.month) || b.totalCents - a.totalCents);
}

/* ---- delivery day costs (A550; Books plan N62; Dec 3, 2026) ---- */
export async function routeCostOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksRptRouteCost")) === "on";
}

/**
 * Per delivery day in the dates: stops (deliveries on event days, pickups on pickup days; not cancelled or expired),
 * miles from the mileage log, fuel and vehicle expenses, and contractor and wage costs entered that day, with the cost
 * per stop. Miles are shown as miles: no rate per mile is guessed (the accountant decides one).
 */
export async function routeCosts(from: string, to: string) {
  const os = await db
    .select({ eventDate: schema.orders.eventDate, pickupDate: schema.orders.pickupDate })
    .from(schema.orders)
    .where(and(lte(schema.orders.eventDate, to), gte(schema.orders.pickupDate, from), NOT_DEAD));
  const miles = await db.select({ day: schema.bookMileage.tripDate, tenths: schema.bookMileage.milesTenths, correctsId: schema.bookMileage.correctsId, id: schema.bookMileage.id }).from(schema.bookMileage).where(and(gte(schema.bookMileage.tripDate, from), lte(schema.bookMileage.tripDate, to)));
  const corrected = new Set(miles.map((x) => x.correctsId).filter((x): x is number => x != null));
  const { entriesBetween } = await import("@/lib/books-reports");
  const entries = await entriesBetween(from, to);
  const m = new Map<string, { day: string; deliveries: number; pickups: number; milesTenths: number; vehicleCents: number; laborCents: number }>();
  const row = (d: string) => m.get(d) ?? (m.set(d, { day: d, deliveries: 0, pickups: 0, milesTenths: 0, vehicleCents: 0, laborCents: 0 }), m.get(d)!);
  for (const o of os) {
    if (o.eventDate >= from && o.eventDate <= to) row(o.eventDate).deliveries++;
    if (o.pickupDate >= from && o.pickupDate <= to) row(o.pickupDate).pickups++;
  }
  for (const x of miles) if (!corrected.has(x.id)) row(x.day).milesTenths += x.tenths;
  for (const e of entries) {
    if (e.kind === "contractor" || (e.kind === "expense" && /wage|labor|payroll|contractor/i.test(e.category ?? ""))) row(e.entryDate).laborCents += e.amountCents;
    else if (e.kind === "expense" && /fuel|vehicle|gas/i.test(e.category ?? "")) row(e.entryDate).vehicleCents += e.amountCents;
  }
  return [...m.values()]
    .filter((r) => r.deliveries || r.pickups || r.milesTenths || r.vehicleCents || r.laborCents)
    .map((r) => {
      const stops = r.deliveries + r.pickups;
      return { ...r, stops, costCents: r.vehicleCents + r.laborCents, perStopCents: stops ? Math.round((r.vehicleCents + r.laborCents) / stops) : null };
    })
    .sort((a, b) => a.day.localeCompare(b.day));
}

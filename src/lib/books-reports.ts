import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { bookKindName, bookMethodName } from "@/lib/bookkeeping-tab-names";
import { todayISO } from "@/lib/dates";
import { localISO } from "@/lib/jewish-calendar";
import { orderNumber } from "@/lib/order-number"; // the order number staff and the accountant see (display only)
import { KIND_LABEL, REPLACES_BUILT_IN, agingBucket, countyFor, openBills, ownerCountyTowns, openInvoices, salesTaxPeriods, solaFee, type EntryKind } from "@/lib/books";
import type { Sheet } from "@/lib/xlsx";
import { getSettings } from "@/lib/settings";
import { agingDays, booksSettings, fiscalStart, law1099Cents, threshold1099For } from "@/lib/books-settings";

/** Bookkeeping reports (Abraham T). All amounts in cents; cash basis (money counted on the day it moves). */

type Entry = typeof schema.bookEntries.$inferSelect;

export async function entriesBetween(from: string, to: string): Promise<Entry[]> {
  await loadPhoneCardWord();
  const rows = await db
    .select()
    .from(schema.bookEntries)
    .where(and(gte(schema.bookEntries.entryDate, from), lte(schema.bookEntries.entryDate, to)))
    .orderBy(asc(schema.bookEntries.entryDate), asc(schema.bookEntries.id));
  // an order marked tax exempt after a payment: that payment's entry is read as exempt too
  const ids = [...new Set(rows.filter((e) => e.orderId && !e.taxExempt && e.taxCents).map((e) => e.orderId!))];
  const exempt = ids.length ? new Set((await db.select({ id: schema.orders.id }).from(schema.orders).where(and(inArray(schema.orders.id, ids), eq(schema.orders.taxExempt, true)))).map((o) => o.id)) : new Set<number>();
  return rows.map((e) => exemptNoTax(e.orderId && exempt.has(e.orderId) ? { ...e, taxExempt: true } : e));
}

/**
 * LONG LIST item 2 (Dec 3, 2026): a tax exempt sale has $0 sales tax in every book and report. A payment taken before
 * the order was marked exempt kept its tax part, which then counted as tax collected (P&L, sales tax by county, the
 * balance sheet, QuickBooks). The books read that part as part of the sale; the saved entry is not changed.
 */
export function exemptNoTax<T extends Pick<Entry, "kind" | "taxExempt" | "taxCents" | "rentalCents">>(e: T): T {
  if (!e.taxExempt || !e.taxCents || !["income", "deposit", "cancellation_fee", "refund"].includes(e.kind)) return e;
  return { ...e, rentalCents: e.rentalCents + e.taxCents, taxCents: 0 };
}

/** Revenue part of a money-in row: the amount less the sales tax collected in it (tax is owed to the state). */
const revenue = (e: Entry) => e.amountCents - e.taxCents;

/**
 * Books audit Dec 2, 2026: years and quarters follow the Owner's fiscal year start (Bookkeeping, Ledger setup,
 * glFiscalYearStartMonth), which its explanation says yearly reports use; they ran January to December whatever it
 * said. January (or nothing set) = exactly as before: "2027", "2027 Q1". Another month: "2027-28", "2027-28 Q1".
 */
export function periodKey(date: string, group: "month" | "quarter" | "year", start = 1) {
  if (group === "month") return date.slice(0, 7);
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const s = start >= 1 && start <= 12 ? Math.trunc(start) : 1;
  const fy = m >= s ? y : y - 1;
  const year = s === 1 ? String(fy) : `${fy}-${String(fy + 1).slice(2)}`;
  if (group === "year") return year;
  return `${year} Q${Math.floor(((m - s + 12) % 12) / 3) + 1}`;
}

export type PnlRow = {
  period: string;
  rental: number;
  delivery: number;
  /** Custom-amount services on bookings (Nov 26, 2026) */
  services: number;
  tips: number;
  otherIncome: number;
  deposits: number;
  cancellationFees: number;
  refunds: number;
  totalIncome: number;
  expenses: Record<string, number>;
  processorFees: number;
  contractors: number;
  totalExpenses: number;
  net: number;
  taxCollected: number;
};

export function pnl(entries: Entry[], group: "month" | "quarter" | "year", start = 1): PnlRow[] {
  const by = new Map<string, PnlRow>();
  for (const e of entries) {
    const k = periodKey(e.entryDate, group, start);
    const r =
      by.get(k) ??
      ({ period: k, rental: 0, delivery: 0, services: 0, tips: 0, otherIncome: 0, deposits: 0, cancellationFees: 0, refunds: 0, totalIncome: 0, expenses: {}, processorFees: 0, contractors: 0, totalExpenses: 0, net: 0, taxCollected: 0 } as PnlRow);
    by.set(k, r);
    switch (e.kind) {
      case "income":
        if (e.rentalCents || e.deliveryCents || e.tipCents || e.servicesCents) {
          r.rental += e.rentalCents;
          r.delivery += e.deliveryCents;
          r.services += e.servicesCents;
          r.tips += e.tipCents;
          r.otherIncome += revenue(e) - e.rentalCents - e.deliveryCents - e.servicesCents - e.tipCents;
        } else r.otherIncome += revenue(e);
        r.taxCollected += e.taxCents;
        break;
      case "deposit":
        r.deposits += revenue(e);
        r.taxCollected += e.taxCents;
        break;
      case "cancellation_fee":
        r.cancellationFees += revenue(e);
        r.taxCollected += e.taxCents;
        break;
      case "refund":
        r.refunds += e.amountCents - e.taxCents;
        r.taxCollected -= e.taxCents;
        break;
      case "expense":
        // Deep check Nov 30 11:58 B3: sales tax paid to the state is not an expense (it was never counted as income;
        // the balance sheet takes it off the tax still owed)
        if (isSalesTaxPayment(e)) break;
        r.expenses[e.category || "Uncategorized"] = (r.expenses[e.category || "Uncategorized"] ?? 0) + e.amountCents;
        break;
      case "processor_fee":
        r.processorFees += e.amountCents;
        break;
      case "contractor":
        r.contractors += e.amountCents;
        break;
    }
  }
  const rows = [...by.values()].sort((a, b) => a.period.localeCompare(b.period));
  for (const r of rows) {
    r.totalIncome = r.rental + r.delivery + r.services + r.tips + r.otherIncome + r.deposits + r.cancellationFees - r.refunds;
    r.totalExpenses = Object.values(r.expenses).reduce((s, v) => s + v, 0) + r.processorFees + r.contractors;
    r.net = r.totalIncome - r.totalExpenses;
  }
  return rows;
}

/** Sales tax paid to the state: entered as an expense in a "Sales tax" category (as the balance sheet reads it). */
export function isSalesTaxPayment(e: Pick<Entry, "kind" | "category">) {
  return e.kind === "expense" && /sales tax/i.test(e.category ?? "");
}

export function cashFlow(entries: Entry[]) {
  const by = new Map<string, { month: string; moneyIn: number; moneyOut: number }>();
  for (const e of entries) {
    const k = e.entryDate.slice(0, 7);
    const r = by.get(k) ?? { month: k, moneyIn: 0, moneyOut: 0 };
    if (["income", "deposit", "cancellation_fee"].includes(e.kind)) r.moneyIn += e.amountCents;
    else r.moneyOut += e.amountCents;
    by.set(k, r);
  }
  let running = 0;
  return [...by.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((r) => ((running += r.moneyIn - r.moneyOut), { ...r, net: r.moneyIn - r.moneyOut, running }));
}

/** The Expenses by Category line an entry counts on (null: not an expense there). Books Spec P5-3: the Ledger's
 * drill-down uses the same rule, so a total and its entries always agree. */
export function expenseCategoryOf(e: Pick<Entry, "kind" | "category">): string | null {
  if (e.kind === "expense" && !isSalesTaxPayment(e)) return e.category || "Uncategorized";
  if (e.kind === "processor_fee") return "Payment processor fees";
  if (e.kind === "contractor") return "Staff and contractors";
  return null;
}

export function expensesByCategory(entries: Entry[]) {
  const m = new Map<string, number>();
  for (const e of entries) {
    const c = expenseCategoryOf(e);
    if (c !== null) m.set(c, (m.get(c) ?? 0) + e.amountCents);
  }
  return [...m.entries()].map(([category, cents]) => ({ category, cents })).sort((a, b) => b.cents - a.cents);
}

/** Income by channel: bookings by how they were made (phone line or staff New booking), plus manual income. */
export async function incomeByChannel(entries: Entry[]) {
  const ids = [...new Set(entries.filter((e) => e.orderId).map((e) => e.orderId!))];
  const orders = ids.length ? await db.select({ id: schema.orders.id, channel: schema.orders.channel }).from(schema.orders).where(inArray(schema.orders.id, ids)) : [];
  const ch = new Map(orders.map((o) => [o.id, o.channel]));
  const label: Record<string, string> = { PHONE: "Phone line", POS: "Staff New booking (POS)", WEB: "Website" };
  const m = new Map<string, number>();
  for (const e of entries) {
    if (!["income", "deposit", "cancellation_fee", "refund"].includes(e.kind)) continue;
    const k = e.orderId ? label[ch.get(e.orderId) ?? ""] ?? "Booking" : "Manual entries (cash, check, Zelle, other)";
    m.set(k, (m.get(k) ?? 0) + (e.kind === "refund" ? -revenue(e) : revenue(e)));
  }
  return [...m.entries()].map(([channel, cents]) => ({ channel, cents })).sort((a, b) => b.cents - a.cents);
}

/**
 * Income by rental item: each paid booking's items (price x quantity) in the range, with that item's repairs and
 * purchase cost, for profit per item.
 */
export async function incomeByItem(entries: Entry[]) {
  const paidIn = entries.filter((e) => e.kind === "income" && e.source === "auto" && e.orderId && e.amountCents > 0);
  // Deep check A20 (Nov 27, 2026): an order counts once, in the period of its first booking payment (not again when
  // the rest is paid later); a fully refunded order doesn't count, a partly refunded one counts what was kept
  const candidates = [...new Set(paidIn.map((e) => e.orderId!))];
  const firsts = candidates.length
    ? ((await db.execute(sql`SELECT order_id, MIN(id)::int AS first_id FROM book_entries WHERE kind = 'income' AND source = 'auto' AND amount_cents > 0 AND order_id IN (${sql.join(candidates.map((i) => sql`${i}`), sql`, `)}) GROUP BY order_id`)).rows as { order_id: number; first_id: number }[])
    : [];
  const here = new Set(paidIn.map((e) => e.id));
  const counted = firsts.filter((f) => here.has(Number(f.first_id))).map((f) => Number(f.order_id));
  const money = counted.length ? await db.select({ id: schema.orders.id, paid: schema.orders.paidCents, refunded: schema.orders.refundedCents }).from(schema.orders).where(inArray(schema.orders.id, counted)) : [];
  const kept = new Map(money.map((o) => [o.id, o.paid > 0 ? Math.max(0, o.paid - o.refunded) / o.paid : 1]));
  const orderIds = counted.filter((id) => (kept.get(id) ?? 1) > 0);
  const items = orderIds.length
    ? await db
        .select({ orderId: schema.orderItems.orderId, productId: schema.orderItems.productId, qty: schema.orderItems.qty, unit: schema.orderItems.unitPriceCents, name: schema.products.name, categoryName: sql<string | null>`(SELECT c.name FROM categories c WHERE c.id = ${schema.products.categoryId})` })
        .from(schema.orderItems)
        .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
        .where(inArray(schema.orderItems.orderId, orderIds))
    : [];
  const equipment = await db.select().from(schema.bookEquipment);
  const m = new Map<number, { productId: number; name: string; rentals: number; listCents: number; secondDayCents: number; discountCents: number; incomeCents: number; repairsCents: number; costCents: number; costsByCategory: Record<string, number> }>();
  const row = (id: number, name: string) => m.get(id) ?? (m.set(id, { productId: id, name, rentals: 0, listCents: 0, secondDayCents: 0, discountCents: 0, incomeCents: 0, repairsCents: 0, costCents: 0, costsByCategory: {} }), m.get(id)!);
  // Books deep check B-05 and LONG LIST item 1 (Dec 3, 2026): an item's income is what the customer really paid for
  // it, not its list price: each booking's rentals (after every offer, the hand price and the "Second day (50% off)"
  // extra) are spread over its items by their list price (with each item's second day), largest remainder to the cent,
  // so the items add up to the booking's rentals. The list price total, the discounts and the second day show beside it.
  const orders = orderIds.length ? await db.select({ id: schema.orders.id, subtotalCents: schema.orders.subtotalCents, offerNote: schema.orders.offerNote, offerDiscountCents: schema.orders.offerDiscountCents, eventDate: schema.orders.eventDate }).from(schema.orders).where(inArray(schema.orders.id, orderIds)) : [];
  const { secondDayItemLines } = await import("@/lib/second-day");
  for (const o of orders) {
    const share = kept.get(o.id) ?? 1;
    const mine = items.filter((i) => i.orderId === o.id);
    if (!mine.length) continue;
    const sd = secondDayItemLines(mine.map((i) => ({ qty: i.qty, name: i.name, unitPriceCents: i.unit, categoryName: i.categoryName })), o);
    const sdLeft = [...(sd?.lines ?? [])];
    const w = mine.map((i) => {
      const at = sdLeft.findIndex((l) => l.name === i.name && l.qty === i.qty);
      const second = at >= 0 ? sdLeft.splice(at, 1)[0].cents : 0;
      return { i, list: i.qty * i.unit, second };
    });
    const listTotal = w.reduce((t, x) => t + x.list + x.second, 0);
    const real = Math.round(o.subtotalCents * share);
    const raw = w.map((x) => (listTotal > 0 ? (real * (x.list + x.second)) / listTotal : real / w.length));
    const got = raw.map(Math.floor);
    let rest = real - got.reduce((t, c) => t + c, 0);
    for (const k of raw.map((v, k) => [v - Math.floor(v), k] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([, k]) => k)) {
      if (rest <= 0) break;
      got[k]++;
      rest--;
    }
    w.forEach((x, k) => {
      const r = row(x.i.productId, x.i.name);
      r.rentals += x.i.qty;
      r.listCents += Math.round((x.list + x.second) * share);
      r.secondDayCents += Math.round(x.second * share);
      r.incomeCents += got[k];
    });
  }
  for (const r of m.values()) r.discountCents = r.listCents - r.incomeCents;
  for (const e of entries)
    if (e.kind === "expense" && e.productId) {
      const r = row(e.productId, e.party || `Item ${e.productId}`);
      r.repairsCents += e.amountCents;
      const c = e.category || "Uncategorized"; // Books #4 (Dec 4, 2026): the same costs by expense category (repairs, cleaning, ...)
      r.costsByCategory[c] = (r.costsByCategory[c] ?? 0) + e.amountCents;
    }
  for (const q of equipment) if (q.productId) row(q.productId, q.name).costCents += q.costCents * q.qty;
  return [...m.values()].map((r) => ({ ...r, profitCents: r.incomeCents - r.repairsCents - r.costCents })).sort((a, b) => b.incomeCents - a.incomeCents);
}

/**
 * Books deep check B-30 (Dec 3, 2026): income by category (Jumping Balloons, Ocean Balls, Laser Tag, ...), Services
 * and Delivery, per month, quarter or year. Each booking payment's rentals are spread over its items' categories the
 * same way as Income by Item (B-05: list price with the second day, largest remainder to the cent), so every column
 * adds up to the P&L's rental, delivery and services for the same dates. Rentals with no item list are "Other rentals".
 */
export async function incomeByCategory(entries: Entry[], group: "month" | "quarter" | "year" = "month", start = 1) {
  const paid = entries.filter((e) => e.kind === "income" && (e.rentalCents || e.deliveryCents || e.servicesCents));
  const ids = [...new Set(paid.map((e) => e.orderId).filter((x): x is number => x != null))];
  const items = ids.length
    ? await db
        .select({ orderId: schema.orderItems.orderId, qty: schema.orderItems.qty, unit: schema.orderItems.unitPriceCents, name: schema.products.name, categoryName: sql<string | null>`(SELECT c.name FROM categories c WHERE c.id = ${schema.products.categoryId})` })
        .from(schema.orderItems)
        .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
        .where(inArray(schema.orderItems.orderId, ids))
    : [];
  const orders = ids.length ? await db.select({ id: schema.orders.id, subtotalCents: schema.orders.subtotalCents, offerNote: schema.orders.offerNote, offerDiscountCents: schema.orders.offerDiscountCents, eventDate: schema.orders.eventDate }).from(schema.orders).where(inArray(schema.orders.id, ids)) : [];
  const { secondDayItemLines } = await import("@/lib/second-day");
  // each order's weight per category (list price plus its second day), as Income by Item spreads it
  const weights = new Map<number, [string, number][]>();
  for (const o of orders) {
    const mine = items.filter((i) => i.orderId === o.id);
    const sd = secondDayItemLines(mine.map((i) => ({ qty: i.qty, name: i.name, unitPriceCents: i.unit, categoryName: i.categoryName })), o);
    const sdLeft = [...(sd?.lines ?? [])];
    const w = new Map<string, number>();
    for (const i of mine) {
      const at = sdLeft.findIndex((l) => l.name === i.name && l.qty === i.qty);
      const second = at >= 0 ? sdLeft.splice(at, 1)[0].cents : 0;
      const cat = i.categoryName || "Other rentals";
      w.set(cat, (w.get(cat) ?? 0) + i.qty * i.unit + second);
    }
    weights.set(o.id, [...w.entries()]);
  }
  const spread = (cents: number, w: [string, number][]): [string, number][] => {
    const total = w.reduce((t, [, v]) => t + v, 0);
    if (!w.length || total <= 0) return [["Other rentals", cents]];
    const raw = w.map(([, v]) => (cents * v) / total);
    const got = raw.map(Math.floor);
    let rest = cents - got.reduce((t, c) => t + c, 0);
    for (const k of raw.map((v, k) => [v - Math.floor(v), k] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([, k]) => k)) {
      if (rest <= 0) break;
      got[k]++;
      rest--;
    }
    return w.map(([name], k) => [name, got[k]]);
  };
  const cells = new Map<string, Map<string, number>>();
  const add = (name: string, period: string, cents: number) => {
    if (!cents) return;
    const r = cells.get(name) ?? (cells.set(name, new Map()), cells.get(name)!);
    r.set(period, (r.get(period) ?? 0) + cents);
  };
  for (const e of paid) {
    const k = periodKey(e.entryDate, group, start);
    for (const [name, c] of spread(e.rentalCents, (e.orderId && weights.get(e.orderId)) || [])) add(name, k, c);
    add("Services", k, e.servicesCents);
    add("Delivery", k, e.deliveryCents);
  }
  const periods = [...new Set(paid.map((e) => periodKey(e.entryDate, group, start)))].sort();
  const last = new Set(["Other rentals", "Services", "Delivery"]);
  const names = [...cells.keys()].sort((a, b) => Number(last.has(a)) - Number(last.has(b)) || (last.has(a) ? [...last].indexOf(a) - [...last].indexOf(b) : a.localeCompare(b)));
  const rows = names.map((name) => {
    const byPeriod = Object.fromEntries(periods.map((p) => [p, cells.get(name)!.get(p) ?? 0]));
    return { name, byPeriod, totalCents: Object.values(byPeriod).reduce((t, v) => t + v, 0) };
  });
  return { periods, rows, totalCents: rows.reduce((t, r) => t + r.totalCents, 0) };
}

/**
 * Books deep check B-35 (Dec 3, 2026): every refund and void of the period, once each: a refund sent (with its
 * overpayment part, when there is one, in the same line), a Sola void, a payment kept as a cancellation fee, and a lost
 * chargeback. With the booking, customer, amount, sales tax part, method, reason, who, and whether the refund is final
 * or was added back to the balance due. Entries fixed by a correction are left out.
 */
export async function refundsReport(entries: Entry[]) {
  const corrected = new Set(entries.filter((e) => e.correctsId != null).map((e) => e.correctsId!));
  const refunds = entries.filter((e) => e.kind === "refund" && e.correctsId == null && !corrected.has(e.id));
  const base = (ref: string | null) => (ref ?? "").replace(/:overpayment$/, "");
  const groups = new Map<string, Entry[]>();
  for (const e of refunds) {
    const k = e.ref ? `${e.orderId ?? ""}|${base(e.ref)}` : `id:${e.id}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const refIds = [...new Set(refunds.map((e) => base(e.ref)).filter(Boolean))];
  const rows = refIds.length ? await db.select().from(schema.orderRefunds).where(inArray(schema.orderRefunds.stripeRefundId, refIds)) : [];
  const byRef = new Map(rows.map((r) => [r.stripeRefundId!, r]));
  const orderIds = [...new Set(refunds.map((e) => e.orderId).filter((x): x is number => x != null))];
  const names = orderIds.length ? ((await db.execute(sql`SELECT o.id, c.name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id IN (${sql.join(orderIds.map((i) => sql`${i}`), sql`, `)})`)).rows as { id: number; name: string | null }[]) : [];
  const customer = new Map(names.map((n) => [Number(n.id), n.name]));
  const userIds = [...new Set([...rows.map((r) => r.userId), ...refunds.map((e) => e.createdBy)].filter((x): x is number => x != null))];
  const users = userIds.length ? await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(inArray(schema.adminUsers.id, userIds)) : [];
  const userName = new Map(users.map((u) => [u.id, u.name]));
  return [...groups.values()]
    .map((g) => {
      const e = g[0];
      const r = byRef.get(base(e.ref));
      const ref = base(e.ref);
      const type = ref.startsWith("sola-void:") ? "Void" : g.some((x) => x.category === "Chargeback") ? "Chargeback" : g.some((x) => x.category === "Kept as cancellation fee") ? "Kept as cancellation fee" : g.every((x) => x.category === "Overpayment (refund due)") ? "Overpayment given back" : "Refund";
      const who = r?.userId != null ? userName.get(r.userId) : e.createdBy != null ? userName.get(e.createdBy) : null;
      return {
        date: g.reduce((m, x) => (x.entryDate < m ? x.entryDate : m), e.entryDate),
        type,
        orderId: e.orderId,
        customer: e.orderId ? (customer.get(e.orderId) ?? null) : e.party,
        cents: g.reduce((t, x) => t + x.amountCents, 0),
        taxCents: g.reduce((t, x) => t + x.taxCents, 0),
        method: methodLabel(e),
        reason: g.map((x) => x.notes).filter(Boolean).join("; ") || e.category || "",
        who: who ?? (r?.source === "stripe_dashboard" ? "Stripe dashboard" : e.source === "auto" ? "Automatic" : ""),
        balance: type === "Refund" || type === "Overpayment given back" ? (r?.balanceMode === "balance" ? "Added back to balance due" : "Final") : "",
        ref: ref || null,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Books deep check B-36 (Dec 3, 2026): money still to collect: every booking that is not cancelled (nor a staff hold
 * that ran out) with a balance due above $0 (balanceDueCents: a refund added back to the balance counts), by event
 * date. Holds (phone and staff holds: not booked yet) are totalled apart from booked orders.
 */
export const NOT_BOOKED_YET = ["HOLD", "ON_HOLD"] as const;
/**
 * Books deep check B-20 (Dec 3, 2026): with deposits on, the balances due in the next 7 days (or already past their
 * day), by the day the rest is due (the delivery day less the days set under the deposit rule). Read only.
 */
export async function balancesDueThisWeek(today = todayISO()) {
  const { getSettings } = await import("@/lib/settings");
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const { depositRule, balanceDueDate } = await import("@/lib/deposit-rules");
  if (!depositRule(st).on) return null;
  const end = new Date(Date.parse(`${today}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const rows = (await moneyToCollect()).rows
    .filter((r) => !r.onHold && r.eventDate && r.eventDate >= today)
    .map((r) => ({ ...r, dueDate: balanceDueDate(String(r.eventDate), st) }))
    .filter((r) => r.dueDate <= end)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.orderId - b.orderId);
  return { rows, totalCents: rows.reduce((t, r) => t + r.dueCents, 0) };
}

export async function moneyToCollect() {
  const { balanceDueCents } = await import("@/lib/balance-due");
  const rows = await db
    .select({ id: schema.orders.id, status: schema.orders.status, eventDate: schema.orders.eventDate, totalCents: schema.orders.totalCents, subtotalCents: schema.orders.subtotalCents, paidCents: schema.orders.paidCents, refundDueAgainCents: schema.orders.refundDueAgainCents, customer: sql<string | null>`(SELECT c.name FROM customers c WHERE c.id = ${schema.orders.customerId})` })
    .from(schema.orders)
    .where(sql`${schema.orders.status} NOT IN ('CANCELLED', 'HOLD_EXPIRED')`);
  const list = rows
    .map((o) => ({ orderId: o.id, status: o.status, eventDate: o.eventDate, customer: o.customer, dueCents: balanceDueCents(o), onHold: (NOT_BOOKED_YET as readonly string[]).includes(o.status) }))
    .filter((o) => o.dueCents > 0)
    .sort((a, b) => String(a.eventDate ?? "").localeCompare(String(b.eventDate ?? "")) || a.orderId - b.orderId);
  return { rows: list, bookedCents: list.filter((o) => !o.onHold).reduce((t, o) => t + o.dueCents, 0), onHoldCents: list.filter((o) => o.onHold).reduce((t, o) => t + o.dueCents, 0) };
}

/**
 * Books deep check B-37 (Dec 3, 2026): card money vs the bank. Each Stripe payout (its payments, refunds and Stripe's
 * actual fees from the balance lines; the bank line of the same amount within 5 days, if any) and each Sola deposit
 * (a bank line the matcher matched to Sola payments: payments, refunds, the fee estimated from the Sola fee rate, and
 * the difference to what the bank received). Sola payment days not matched to any bank line are listed too.
 */
export type PayoutRow = { provider: "Stripe" | "Sola"; date: string; ref: string; grossCents: number; refundsCents: number; feesCents: number; feesEstimated: boolean; expectedCents: number; bankCents: number | null; matched: boolean; differenceCents: number | null };
export async function payoutReconciliation(from: string, to: string): Promise<PayoutRow[]> {
  const out: PayoutRow[] = [];
  const near = (a: string, b: string, days: number) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) <= days * 86_400_000;
  const bank = await db.select().from(schema.bookBankLines).where(and(eq(schema.bookBankLines.account, "bank"), gte(schema.bookBankLines.lineDate, from), sql`${schema.bookBankLines.amountCents} > 0`));
  const nyDay = (d: Date | null) => (d ? d.toLocaleDateString("en-CA", { timeZone: "America/New_York" }) : "");
  // Stripe payouts
  const payouts = (await db.select().from(schema.stripePayouts)).filter((p) => { const d = nyDay(p.arrivalDate ?? p.createdAt); return d >= from && d <= to; });
  const lines = payouts.length ? await db.select().from(schema.stripeBalanceLines).where(inArray(schema.stripeBalanceLines.payoutId, payouts.map((p) => p.id))) : [];
  const usedBank = new Set<number>();
  for (const p of payouts) {
    const mine = lines.filter((l) => l.payoutId === p.id && l.type !== "payout");
    const date = nyDay(p.arrivalDate ?? p.createdAt);
    const b = bank.find((l) => !usedBank.has(l.id) && l.amountCents === p.amountCents && near(l.lineDate, date, 5));
    if (b) usedBank.add(b.id);
    const gross = mine.filter((l) => l.amountCents > 0).reduce((t, l) => t + l.amountCents, 0);
    const refunds = mine.filter((l) => l.amountCents < 0).reduce((t, l) => t - l.amountCents, 0);
    const fees = mine.reduce((t, l) => t + l.feeCents, 0);
    const expected = mine.length ? mine.reduce((t, l) => t + l.netCents, 0) : p.amountCents;
    out.push({ provider: "Stripe", date, ref: p.id, grossCents: gross, refundsCents: refunds, feesCents: fees, feesEstimated: false, expectedCents: expected, bankCents: b?.amountCents ?? null, matched: Boolean(b), differenceCents: b ? b.amountCents - expected : null });
  }
  // Sola deposits: bank lines matched to Sola payments
  const st = await getSettings();
  const entries = await db.select().from(schema.bookEntries).where(and(gte(schema.bookEntries.entryDate, new Date(Date.parse(`${from}T12:00:00Z`) - 10 * 86_400_000).toISOString().slice(0, 10)), lte(schema.bookEntries.entryDate, to), inArray(schema.bookEntries.method, ["sola", "sola_phonepay"])));
  const byId = new Map(entries.map((e) => [e.id, e]));
  const inDeposit = new Set<number>();
  for (const l of bank.filter((x) => x.status === "matched" && x.lineDate <= to)) {
    const mine = (l.matchedEntryIds ?? []).map((i) => byId.get(i)).filter((e): e is NonNullable<typeof e> => Boolean(e));
    if (!mine.length || !mine.some((e) => e.kind === "income")) continue;
    mine.forEach((e) => inDeposit.add(e.id));
    const gross = mine.filter((e) => e.kind !== "refund").reduce((t, e) => t + e.amountCents, 0);
    const refunds = mine.filter((e) => e.kind === "refund").reduce((t, e) => t + e.amountCents, 0);
    const fees = mine.filter((e) => e.kind !== "refund").reduce((t, e) => t + solaFee(e.amountCents, st.solaFeePercent, st.solaFeeCents), 0);
    const expected = gross - refunds - fees;
    out.push({ provider: "Sola", date: l.lineDate, ref: `Bank line ${l.id}`, grossCents: gross, refundsCents: refunds, feesCents: fees, feesEstimated: true, expectedCents: expected, bankCents: l.amountCents, matched: true, differenceCents: l.amountCents - expected });
  }
  const loose = new Map<string, typeof entries>();
  for (const e of entries) if (e.entryDate >= from && e.kind === "income" && e.correctsId == null && !inDeposit.has(e.id)) loose.set(e.entryDate, [...(loose.get(e.entryDate) ?? []), e]);
  for (const [day, mine] of loose) {
    const gross = mine.reduce((t, e) => t + e.amountCents, 0);
    const fees = mine.reduce((t, e) => t + solaFee(e.amountCents, st.solaFeePercent, st.solaFeeCents), 0);
    out.push({ provider: "Sola", date: day, ref: `Payments of ${day}`, grossCents: gross, refundsCents: 0, feesCents: fees, feesEstimated: true, expectedCents: gross - fees, bankCents: null, matched: false, differenceCents: null });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.provider.localeCompare(b.provider));
}

/**
 * Books deep check B-38 (Dec 3, 2026): expenses above the Owner's amount ("Ask for a Receipt Over", Books Options; empty
 * = off, today) that have no receipt file, from the given date on. Corrected expenses are left out.
 */
export function parseReceiptOver(raw: unknown): number | null {
  const m = /^\s*\$?(\d{1,7}(?:\.\d{1,2})?)\s*$/.exec(String(raw ?? ""));
  return m ? Math.round(Number(m[1]) * 100) : null;
}
export async function missingReceipts(from: string, to = todayISO()) {
  const { booksOptionNow } = await import("@/lib/books-options");
  const over = parseReceiptOver(await booksOptionNow("booksReceiptOver"));
  if (over == null) return null;
  const list = (await entriesBetween(from, to)).filter((e) => (e.kind === "expense" || e.kind === "contractor") && e.amountCents > over && e.fileId == null);
  const corrected = new Set((await entriesBetween(from, "2999-12-31")).filter((e) => e.correctsId != null).map((e) => e.correctsId!));
  return { overCents: over, rows: list.filter((e) => e.correctsId == null && !corrected.has(e.id)) };
}

/**
 * Books deep check B-39 (Dec 3, 2026): discounts given, per booking (by event date, cancelled left out): the list price
 * of the items, the offer applied (one discount per order: its name and amount, the customer discount included), the
 * change from a price set by hand, and the second day at 50% (an extra charge, shown apart); totals per offer per month.
 * Read from the order as saved (offerNote, offerDiscountCents, handPriceCents), so no new field is needed.
 */
export async function discountsGiven(from: string, to: string) {
  const orders = await db
    .select({ id: schema.orders.id, eventDate: schema.orders.eventDate, status: schema.orders.status, subtotalCents: schema.orders.subtotalCents, offerNote: schema.orders.offerNote, offerDiscountCents: schema.orders.offerDiscountCents, handPriceCents: schema.orders.handPriceCents, handPriceReason: schema.orders.handPriceReason })
    .from(schema.orders)
    .where(and(gte(schema.orders.eventDate, from), lte(schema.orders.eventDate, to), sql`${schema.orders.status} NOT IN ('CANCELLED', 'HOLD_EXPIRED')`));
  const ids = orders.map((o) => o.id);
  const items = ids.length
    ? await db.select({ orderId: schema.orderItems.orderId, qty: schema.orderItems.qty, unit: schema.orderItems.unitPriceCents, name: schema.products.name, categoryName: sql<string | null>`(SELECT c.name FROM categories c WHERE c.id = ${schema.products.categoryId})` }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).where(inArray(schema.orderItems.orderId, ids))
    : [];
  const { secondDayItemLines } = await import("@/lib/second-day");
  const rows = orders
    .map((o) => {
      const mine = items.filter((i) => i.orderId === o.id);
      const listCents = mine.reduce((t, i) => t + i.qty * i.unit, 0);
      const sd = secondDayItemLines(mine.map((i) => ({ qty: i.qty, name: i.name, unitPriceCents: i.unit, categoryName: i.categoryName })), o);
      const secondDayCents = sd ? sd.lines.reduce((t, l) => t + l.cents, 0) : 0;
      const offerCents = o.handPriceCents == null && o.offerDiscountCents > 0 ? o.offerDiscountCents : 0;
      const handCents = o.handPriceCents != null ? listCents + secondDayCents - o.handPriceCents : 0;
      return { orderId: o.id, eventDate: o.eventDate, listCents, offer: offerCents ? (o.offerNote ?? "Offer") : "", offerCents, handCents, handReason: o.handPriceReason ?? "", secondDayCents, totalCents: offerCents + handCents };
    })
    .filter((r) => r.offerCents || r.handCents || r.secondDayCents)
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.orderId - b.orderId);
  const totals = new Map<string, { month: string; name: string; count: number; cents: number }>();
  const add = (month: string, name: string, cents: number) => {
    if (!cents) return;
    const k = `${month}|${name}`;
    const t = totals.get(k) ?? { month, name, count: 0, cents: 0 };
    t.count++;
    t.cents += cents;
    totals.set(k, t);
  };
  for (const r of rows) {
    add(r.eventDate.slice(0, 7), r.offer, r.offerCents);
    add(r.eventDate.slice(0, 7), "Price set by hand", r.handCents);
  }
  return { rows, totals: [...totals.values()].sort((a, b) => a.month.localeCompare(b.month) || b.cents - a.cents) };
}

export async function receivablesAging(today = todayISO(), asOf?: string) {
  const edges = agingDays(await booksSettings());
  return (await openInvoices(asOf)).filter((i) => i.balanceCents > 0).map((i) => ({ ...i, bucket: agingBucket(i.dueDate, today, edges) }));
}

export async function payablesAging(today = todayISO(), asOf?: string) {
  const edges = agingDays(await booksSettings());
  return (await openBills(asOf)).filter((b) => b.balanceCents > 0).map((b) => ({ ...b, bucket: agingBucket(b.dueDate, today, edges) }));
}

/** Sales tax for a period: taxable and tax-exempt sales, tax collected by county. */
/**
 * Books deep check B-23 (Dec 3, 2026): which money counts in a sales tax period. "Date paid" (today): the payments made
 * in it. "Rental date" (the accountant's OK, Books Options): a booking's money counts in the period of its delivery day,
 * whenever it was paid; money with no booking stays by the date paid. Over a whole year of bookings the totals match.
 */
export const TAX_BASIS_LABEL = { paid: "Counted by the date paid", rental: "Counted by the rental date" } as const;
export async function taxBasis(): Promise<keyof typeof TAX_BASIS_LABEL> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksTaxBasis")) === "rental" ? "rental" : "paid";
}
export async function salesEntries(from: string, to: string, basis?: keyof typeof TAX_BASIS_LABEL) {
  const b = basis ?? (await taxBasis());
  // Deep check A13: a second charge on a paid order (refund due) is not a sale
  // BK-06: bank interest and owner money left out when the Owner chose "Not sales at all" (with the accountant's OK)
  const O = await import("@/lib/books-options");
  const io = await O.booksOptionNow("booksInterestOwnerMoney");
  const own = await O.booksOptionNow("booksNotSalesCategories");
  // New plan A100 (Books Options "Gift Cards", accountant): a gift card sold is not a sale; it is taxed when used
  const G = await import("@/lib/books-gift-cards");
  const giftLater = await G.giftAtRedemption();
  const isSale = (e: Entry) => ["income", "deposit", "cancellation_fee", "refund"].includes(e.kind) && e.category !== "Overpayment (refund due)" && !(io === "notSales" && !e.orderId && O.isInterestOrOwnerMoney(e.category, own)) && !(giftLater && G.isGiftSale(e));
  if (b === "paid") return (await entriesBetween(from, to)).filter(isSale);
  const inRange = new Set((await db.select({ id: schema.orders.id }).from(schema.orders).where(and(gte(schema.orders.eventDate, from), lte(schema.orders.eventDate, to)))).map((o) => o.id));
  const wideFrom = new Date(Date.parse(`${from}T12:00:00Z`) - 3 * 366 * 86_400_000).toISOString().slice(0, 10);
  const wideTo = new Date(Date.parse(`${to}T12:00:00Z`) + 3 * 366 * 86_400_000).toISOString().slice(0, 10);
  const all = (await entriesBetween(wideFrom, wideTo)).filter(isSale);
  const withOrder = all.filter((e) => e.orderId);
  const ordersKnown = new Set(withOrder.length ? (await db.select({ id: schema.orders.id }).from(schema.orders).where(inArray(schema.orders.id, [...new Set(withOrder.map((e) => e.orderId!))]))).map((o) => o.id) : []);
  return all.filter((e) => (e.orderId && ordersKnown.has(e.orderId) ? inRange.has(e.orderId) : e.entryDate >= from && e.entryDate <= to));
}

/** B-24: why a booking had no sales tax though it is not tax exempt. */
export function nonTaxableReason(taxPercent: string | null | undefined) {
  return taxPercent != null && String(taxPercent).trim() !== "" && Number(taxPercent) === 0 ? "Tax rate 0% (zone or county rate)" : "No sales tax on the booking";
}

export async function salesTaxSummary(from: string, to: string, basis?: keyof typeof TAX_BASIS_LABEL) {
  const used = basis ?? (await taxBasis());
  const entries = await salesEntries(from, to, used);
  const ids = [...new Set(entries.filter((e) => e.orderId && !e.county).map((e) => e.orderId!))];
  const addr = ids.length ? new Map((await db.select({ id: schema.orders.id, a: schema.orders.deliveryAddress }).from(schema.orders).where(inArray(schema.orders.id, ids))).map((o) => [o.id, o.a])) : new Map();
  // Books audit Dec 2, 2026: the towns the Owner added (Bookkeeping, Settings); a payment booked as "Orange (check)"
  // before its town was added is put in its county now, from the booking's address
  const extra = await ownerCountyTowns();
  // Books deep check B-08: with the Owner's own whole list, every booking's county is read again from its address (a
  // town removed or moved changes its earlier sales too)
  const replaced = Boolean((extra as { [REPLACES_BUILT_IN]?: boolean })[REPLACES_BUILT_IN]);
  const unsure = Object.keys(extra).length ? [...new Set(entries.filter((e) => e.orderId && (replaced || e.county === "Orange (check)") && !addr.has(e.orderId)).map((e) => e.orderId!))] : [];
  if (unsure.length) for (const o of await db.select({ id: schema.orders.id, a: schema.orders.deliveryAddress }).from(schema.orders).where(inArray(schema.orders.id, unsure))) addr.set(o.id, o.a);
  // Books deep check B-24 (Dec 3, 2026): a booking with $0 tax that is not ticked Tax exempt (a zone rate of 0%, say) is a
  // non-taxable sale, never an exempt one with no certificate (payments booked before were guessed exempt from the $0)
  const bookingIds = [...new Set(entries.filter((e) => e.orderId).map((e) => e.orderId!))];
  const zeroTax = new Map<number, string>();
  if (bookingIds.length)
    for (const o of await db.select({ id: schema.orders.id, taxExempt: schema.orders.taxExempt, taxCents: schema.orders.taxCents, taxPercent: schema.orders.taxPercent, subtotalCents: schema.orders.subtotalCents }).from(schema.orders).where(inArray(schema.orders.id, bookingIds)))
      if (!o.taxExempt && o.taxCents === 0 && o.subtotalCents > 0) zeroTax.set(o.id, nonTaxableReason(o.taxPercent));
  const by = new Map<string, { county: string; taxableCents: number; taxCents: number; exemptCents: number; nonTaxableCents: number }>();
  const nonTaxable: { date: string; orderId: number; cents: number; reason: string }[] = [];
  // BK-06: "Their own tax-exempt line"
  const O6 = await import("@/lib/books-options");
  const ownLine = (await O6.booksOptionNow("booksInterestOwnerMoney")) === "ownLine";
  const ownCats = await O6.booksOptionNow("booksNotSalesCategories");
  for (const e of entries) {
    if (ownLine && !e.orderId && O6.isInterestOrOwnerMoney(e.category, ownCats)) {
      const r = by.get(O6.INTEREST_OWNER_LINE) ?? { county: O6.INTEREST_OWNER_LINE, taxableCents: 0, taxCents: 0, exemptCents: 0, nonTaxableCents: 0 };
      r.exemptCents += (e.amountCents - e.taxCents - e.tipCents) * (e.kind === "refund" ? -1 : 1);
      by.set(O6.INTEREST_OWNER_LINE, r);
      continue;
    }
    const county = (e.county && !((replaced || e.county === "Orange (check)") && e.orderId && Object.keys(extra).length) ? e.county : null) || (e.orderId ? countyFor(addr.get(e.orderId), extra) : "Orange (check)");
    const r = by.get(county) ?? { county, taxableCents: 0, taxCents: 0, exemptCents: 0, nonTaxableCents: 0 };
    const sign = e.kind === "refund" ? -1 : 1;
    const sale = (e.amountCents - e.taxCents - e.tipCents) * sign;
    if (e.orderId && zeroTax.has(e.orderId) && e.taxCents === 0) {
      r.nonTaxableCents += sale;
      nonTaxable.push({ date: e.entryDate, orderId: e.orderId, cents: sale, reason: zeroTax.get(e.orderId)! });
    }
    // Books deep check B-02: a hand line with no tax counts as exempt only when it is not for a booking (a booking's
    // own correction line follows the booking's Tax exempt tick)
    else if (e.taxExempt || (e.taxCents === 0 && e.source === "manual" && !e.orderId)) r.exemptCents += sale;
    else r.taxableCents += sale;
    r.taxCents += e.taxCents * sign;
    by.set(county, r);
  }
  const rows = [...by.values()].sort((a, b) => a.county.localeCompare(b.county));
  return {
    basis: used,
    rows,
    nonTaxable,
    taxableCents: rows.reduce((s, r) => s + r.taxableCents, 0),
    exemptCents: rows.reduce((s, r) => s + r.exemptCents, 0),
    nonTaxableCents: rows.reduce((s, r) => s + r.nonTaxableCents, 0),
    taxCents: rows.reduce((s, r) => s + r.taxCents, 0),
  };
}

export async function salesTaxYear(year: number) {
  const { booksSettings, salesTaxFrequency } = await import("@/lib/books-settings");
  return Promise.all(salesTaxPeriods(year, salesTaxFrequency(await booksSettings())).map(async (p) => ({ ...p, ...(await salesTaxSummary(p.from, p.to)) })));
}

/** Straight-line depreciation list for the accountant (the accountant chooses the real tax method, e.g. Section 179). */
export async function depreciation(year: number, throughMonth = 12) {
  const items = await db.select().from(schema.bookEquipment).orderBy(asc(schema.bookEquipment.purchaseDate));
  // Books Spec P4-19: with "Equipment Details" (the accountant's OK) it starts at the in-service date and stops at the
  // salvage value; otherwise as today (from the purchase date, down to zero)
  const details = (await (await import("@/lib/books-options")).booksOptionNow("booksEquipmentDetails")) === "on";
  // Deep check Nov 30 06:00 A9: the balance sheet "as of" a date counts that year only through its month (it took the
  // whole year: equipment bought Jan 2025 over 5 years showed $7,200 on Jan 31, 2026 instead of $9,400)
  const upTo = Math.min(12, Math.max(1, Math.floor(throughMonth)));
  return items.map((q) => {
    const cost = q.costCents * q.qty;
    const salvage = details ? Math.min(cost, Math.max(0, (q.salvageCents ?? 0) * q.qty)) : 0;
    const base = cost - salvage;
    const perYear = Math.round(base / Math.max(1, q.lifeYears));
    const startDate = details && q.inServiceDate ? q.inServiceDate : q.purchaseDate;
    const start = Number(startDate.slice(0, 4));
    const firstMonth = Number(startDate.slice(5, 7));
    // Books deep check B-44 (Dec 3, 2026): sold or thrown away: depreciation runs through that month, then stops
    const goneY = q.disposedOn ? Number(q.disposedOn.slice(0, 4)) : null;
    const goneM = q.disposedOn ? Number(q.disposedOn.slice(5, 7)) : 12;
    const months = (y: number) => {
      if (goneY != null && y > goneY) return 0;
      const from = y === start ? firstMonth : 1;
      const to = Math.min(y === year ? upTo : 12, goneY === y ? goneM : 12);
      return Math.max(0, to - from + 1);
    };
    const portion = (y: number) => (y < start ? 0 : months(y) === 12 ? perYear : Math.round((perYear * months(y)) / 12));
    const through = (last: number) => {
      let acc = 0;
      for (let y = start; y <= last; y++) acc = Math.min(base, acc + portion(y));
      return acc;
    };
    const accumulated = through(year);
    const thisYear = accumulated - through(year - 1);
    // gone by the end of the period read: no value left on the balance sheet; the gain or loss in the year it went
    const gone = goneY != null && (goneY < year || (goneY === year && goneM <= upTo));
    const gainLossCents = goneY === year && gone ? (q.disposedCents ?? 0) - (cost - accumulated) : null;
    return { ...q, totalCostCents: cost, thisYearCents: thisYear, accumulatedCents: accumulated, bookValueCents: gone ? 0 : cost - accumulated, gainLossCents };
  });
}

/** 1099 reporting threshold for nonemployee pay: $600 through 2025 payments, $2,000 from 2026 (confirm with the accountant). */
export const threshold1099 = (year: number) => law1099Cents(year);

export async function people1099(year: number) {
  const entries = (await entriesBetween(`${year}-01-01`, `${year}-12-31`)).filter((e) => e.kind === "contractor");
  const m = new Map<string, { name: string; cents: number; payments: number }>();
  for (const e of entries) {
    // Books audit Dec 2, 2026: one person typed two ways ("John Smith", "john smith ") was two people, each under the
    // 1099 amount; the same name in any capitals and spacing is one person (shown as first typed)
    const name = (e.personName || e.party || "").trim().replace(/\s+/g, " ") || "Unnamed";
    const k = name.toLowerCase();
    const r = m.get(k) ?? { name, cents: 0, payments: 0 };
    r.cents += e.amountCents;
    r.payments += e.amountCents > 0 ? 1 : 0;
    m.set(k, r);
  }
  const limit = threshold1099For(year, await booksSettings()); // item 72: the accountant-approved amount, else the law's
  return [...m.values()].map((r) => ({ ...r, needs1099: r.cents >= limit })).sort((a, b) => b.cents - a.cents);
}

export async function mileageSummary(from: string, to: string) {
  const trips = await db.select().from(schema.bookMileage).where(and(gte(schema.bookMileage.tripDate, from), lte(schema.bookMileage.tripDate, to))).orderBy(asc(schema.bookMileage.tripDate));
  // Books audit Dec 3, 2026: one vehicle typed two ways ("Van 1", "van 1 ") was two vehicles; the same name in any
  // capitals and spacing is one vehicle (shown as first typed)
  const byVehicle = new Map<string, { vehicle: string; tenths: number }>();
  for (const t of trips) {
    const vehicle = (t.vehicle ?? "").trim().replace(/\s+/g, " ") || "Unnamed vehicle";
    const k = vehicle.toLowerCase();
    const r = byVehicle.get(k) ?? { vehicle, tenths: 0 };
    r.tenths += t.milesTenths;
    byVehicle.set(k, r);
  }
  return { trips, totalTenths: trips.reduce((s, t) => s + t.milesTenths, 0), byVehicle: [...byVehicle.values()] };
}

/** Sola payments with the estimated fee and net deposit (actual fees can be entered as Processor fee entries). */
export function processorView(entries: Entry[], percent: string, fixed: string) {
  const sola = entries.filter((e) => e.kind === "income" && (e.method === "sola" || e.method === "sola_phonepay"));
  const rows = sola.map((e) => ({ id: e.id, date: e.entryDate, orderId: e.orderId, ref: e.ref, grossCents: e.amountCents, feeCents: e.amountCents > 0 ? solaFee(e.amountCents, percent, fixed) : -solaFee(-e.amountCents, percent, fixed) }));
  const actualFees = entries.filter((e) => e.kind === "processor_fee").reduce((s, e) => s + e.amountCents, 0);
  return {
    rows: rows.map((r) => ({ ...r, netCents: r.grossCents - r.feeCents })),
    grossCents: rows.reduce((s, r) => s + r.grossCents, 0),
    estFeesCents: rows.reduce((s, r) => s + r.feeCents, 0),
    actualFeesCents: actualFees,
  };
}

/**
 * Balance sheet as of a date (cash basis, Abraham DD). Assets: cash (opening balance from Settings plus every money
 * movement in the books since), money customers owe (open invoices), equipment at book value. Liabilities: bills I
 * owe, and sales tax collected but not yet paid (payments entered as expenses in a "Sales tax" category). Equity is
 * what's left.
 */
/** Books deep check B-28 (Dec 3, 2026): said on the balance sheet and its download while no opening balance is set. */
export const OPENING_NOT_SET = "Opening balance not set: cash is only what the books recorded.";

/** "12,345.67 on 2027-03-01" (the bank balance from a statement, Books Options); null when empty or wrong. */
export function parseBankBalance(raw: unknown): { cents: number; date: string } | null {
  const m = /^\s*(-?)\$?([\d,]{1,12}(?:\.\d{1,2})?)\s+on\s+(\d{4}-\d{2}-\d{2})\s*$/i.exec(String(raw ?? ""));
  if (!m || Number.isNaN(Date.parse(`${m[3]}T12:00:00Z`))) return null;
  const cents = Math.round(Number(m[2].replace(/,/g, "")) * 100);
  return Number.isFinite(cents) ? { cents: m[1] ? -cents : cents, date: m[3] } : null;
}

/** B-28: the bank's balance (from the Owner's statement) next to the books' cash on the same day, and the difference. */
export async function bankCheck() {
  const { booksOptionNow } = await import("@/lib/books-options");
  const bank = parseBankBalance(await booksOptionNow("booksBankBalance"));
  if (!bank) return null;
  const books = (await balanceSheet(bank.date)).cash;
  return { date: bank.date, bankCents: bank.cents, booksCents: books, differenceCents: bank.cents - books };
}

export async function balanceSheet(asOf: string) {
  const st = await getSettings();
  const opening = Number(st.bookOpeningCashCents) || 0;
  const since = /^\d{4}-\d{2}-\d{2}$/.test(st.bookOpeningDate) ? st.bookOpeningDate : "2000-01-01";
  const entries = await entriesBetween(since, asOf);
  const cash = opening + entries.reduce((s, e) => s + (["income", "deposit", "cancellation_fee"].includes(e.kind) ? e.amountCents : -e.amountCents), 0);
  const ar = (await receivablesAging(asOf, asOf)).reduce((s, i) => s + i.balanceCents, 0);
  const equipment = (await depreciation(Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)))).filter((q) => q.purchaseDate <= asOf).reduce((s, q) => s + q.bookValueCents, 0);
  const ap = (await payablesAging(asOf, asOf)).reduce((s, b) => s + b.balanceCents, 0);
  const all = await entriesBetween("2000-01-01", asOf);
  const taxCollected = all.reduce((s, e) => s + (e.kind === "refund" ? -e.taxCents : ["income", "deposit", "cancellation_fee"].includes(e.kind) ? e.taxCents : 0), 0);
  const taxPaid = all.filter(isSalesTaxPayment).reduce((s, e) => s + e.amountCents, 0);
  const taxPayable = Math.max(0, taxCollected - taxPaid);
  const assets = cash + ar + equipment;
  const liabilities = ap + taxPayable;
  return { asOf, openingDate: since === "2000-01-01" ? null : since, cash, ar, equipment, assets, ap, taxPayable, liabilities, equity: assets - liabilities };
}

/** Date presets for every report: this month, last month, this quarter, year to date, last year. */
export function datePresets(today: string, start = 1): { key: string; label: string; from: string; to: string }[] {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const pad = (n: number) => String(n).padStart(2, "0");
  const lastDay = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  const pm = m === 1 ? 12 : m - 1;
  const py = m === 1 ? y - 1 : y;
  // Books audit Dec 2, 2026: quarters and years from the fiscal year start (January = as before)
  const s = start >= 1 && start <= 12 ? Math.trunc(start) : 1;
  const fy = m >= s ? y : y - 1;
  const at = (n: number) => ({ y: fy + Math.floor((s - 1 + n) / 12), m: ((s - 1 + n) % 12) + 1 }); // n months after the year starts
  const iso = (p: { y: number; m: number }, last = false) => `${p.y}-${pad(p.m)}-${last ? pad(lastDay(p.y, p.m)) : "01"}`;
  const q = Math.floor(((m - s + 12) % 12) / 3);
  const yearEnd = at(11);
  const lastYearStart = { y: fy - 1, m: s };
  const lastYearEnd = { y: yearEnd.y - 1, m: yearEnd.m };
  return [
    { key: "this-month", label: "This month", from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay(y, m))}` },
    { key: "last-month", label: "Last month", from: `${py}-${pad(pm)}-01`, to: `${py}-${pad(pm)}-${pad(lastDay(py, pm))}` },
    { key: "quarter", label: "This quarter", from: iso(at(q * 3)), to: iso(at(q * 3 + 2), true) },
    { key: "ytd", label: "Year to date", from: iso(at(0)), to: today },
    { key: "last-year", label: "Last year", from: iso(lastYearStart), to: iso(lastYearEnd, true) },
  ];
}

/**
 * Books deep check B-40 (Dec 3, 2026): more date choices, shown after today's five: today, yesterday, this week and
 * last week (Sunday to Shabbos), last quarter (of the fiscal year), this and last NY sales tax period (Dec - Feb runs
 * across the new year), and this calendar year.
 */
export function morePresets(today: string, start = 1, frequency: "quarterly" | "annual" | "monthly" = "quarterly"): { key: string; label: string; from: string; to: string }[] {
  const day = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const sun = day(today, -dow);
  const quarter = datePresets(today, start).find((p) => p.key === "quarter")!;
  const lastQEnd = day(quarter.from, -1);
  const lastQ = datePresets(lastQEnd, start).find((p) => p.key === "quarter")!;
  const y = Number(today.slice(0, 4));
  const periods = [y - 1, y, y + 1].flatMap((yr) => salesTaxPeriods(yr, frequency === "annual" ? "annual" : "quarterly"));
  const thisP = periods.find((p) => today >= p.from && today <= p.to)!;
  const lastP = periods.filter((p) => p.to < thisP.from).sort((a, b) => b.to.localeCompare(a.to))[0];
  return [
    { key: "today", label: "Today", from: today, to: today },
    { key: "yesterday", label: "Yesterday", from: day(today, -1), to: day(today, -1) },
    { key: "this-week", label: "This week (Sunday to Shabbos)", from: sun, to: day(sun, 6) },
    { key: "last-week", label: "Last week", from: day(sun, -7), to: day(sun, -1) },
    { key: "last-quarter", label: "Last quarter", from: lastQ.from, to: lastQ.to },
    { key: "tax-period", label: `This NY tax period (${thisP.label})`, from: thisP.from, to: thisP.to },
    { key: "last-tax-period", label: `Last NY tax period (${lastP.label})`, from: lastP.from, to: lastP.to },
    { key: "this-year", label: "This year", from: `${y}-01-01`, to: `${y}-12-31` },
  ];
}

/* ---------------- exports ---------------- */

const $ = (c: number) => Math.round(c) / 100;

export const BOOK_REPORTS = ["ledger", "pnl", "balance-sheet", "cashflow", "by-item", "by-channel", "expenses", "aging", "sales-tax", "equipment", "1099", "mileage", "payments-received", "by-method", "tax-exempt", "by-category", "refunds", "to-collect", "payouts", "discounts"] as const;
export type BookReport = (typeof BOOK_REPORTS)[number];
export const BOOK_REPORT_LABEL: Record<BookReport, string> = {
  ledger: "All entries (ledger)",
  pnl: "Profit and loss",
  "balance-sheet": "Balance sheet",
  cashflow: "Cash flow",
  "by-item": "Income and profit by item",
  "by-channel": "Income by channel",
  expenses: "Expenses by category",
  aging: "Receivables and payables aging",
  "sales-tax": "Sales tax summary",
  equipment: "Equipment depreciation list",
  "1099": "Staff and contractor totals (1099)",
  mileage: "Mileage log",
  "payments-received": "Payments received",
  "by-method": "Payments by method",
  "tax-exempt": "Tax-exempt sales",
  "by-category": "Income by category",
  refunds: "Refunds and voids",
  "to-collect": "Money still to collect",
  payouts: "Card money and the bank",
  discounts: "Discounts given",
};

/**
 * Books deep check B-13 (Dec 3, 2026): every tax-exempt sale of the period with what an auditor asks for: the
 * organization, its exempt number (or a government purchase order), the amount, the county, whether the certificate is
 * on file, and when the form was sent. Sales without a certificate come first. The total equals the exempt sales of the
 * sales tax summary for booking payments (hand-entered exempt lines are listed too, with no booking).
 */
export async function taxExemptSales(from: string, to: string) {
  const entries = (await salesEntries(from, to)).filter((e) => e.taxExempt);
  const ids = [...new Set(entries.map((e) => e.orderId).filter((x): x is number => x != null))];
  const orders = ids.length
    ? ((await db.execute(sql`SELECT o.id, o.exempt_number, o.exempt_file_id, o.exempt_form_sent_at, o.delivery_address, o.tax_exempt, o.tax_cents, o.subtotal_cents, c.name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`)).rows as { id: number; exempt_number: string | null; exempt_file_id: number | null; exempt_form_sent_at: string | Date | null; delivery_address: string | null; tax_exempt: boolean; tax_cents: number; subtotal_cents: number; name: string | null }[])
    : [];
  const byId = new Map(orders.map((o) => [Number(o.id), o]));
  // B-24: a booking with $0 tax that is not ticked Tax exempt is non-taxable, not an exempt sale
  const rows = entries.filter((e) => { const o = e.orderId ? byId.get(e.orderId) : undefined; return !(o && !o.tax_exempt && Number(o.tax_cents) === 0 && Number(o.subtotal_cents) > 0); }).map((e) => {
    const o = e.orderId ? byId.get(e.orderId) : undefined;
    const sign = e.kind === "refund" ? -1 : 1;
    const sent = o?.exempt_form_sent_at ? localISO(new Date(o.exempt_form_sent_at as string)) : null; // the New York day (was the UTC day: an evening send showed the next day)
    return {
      date: e.entryDate,
      entryId: e.id,
      orderId: e.orderId,
      organization: o?.name ?? e.party ?? "",
      exemptNumber: o?.exempt_number ?? null,
      cents: sign * (e.amountCents - e.taxCents - e.tipCents),
      county: e.county ?? "",
      certificateOnFile: Boolean(o?.exempt_file_id),
      fileId: o?.exempt_file_id ?? null,
      formSent: sent,
    };
  });
  rows.sort((a, b) => Number(a.certificateOnFile) - Number(b.certificateOnFile) || a.date.localeCompare(b.date) || a.entryId - b.entryId);
  return { rows, totalCents: rows.reduce((t, r) => t + r.cents, 0) };
}

/**
 * Books deep check B-06 and B-32 (Dec 3, 2026): money by the day it was received and by each payment's own method
 * (an order paid $100 cash and $50 card shows both), from the books' own lines. A refund is minus.
 */
export const METHOD_LABEL: Record<string, string> = { cash: "Cash", check: "Check", zelle: "Zelle", card: "Card", sola: "Card (Sola)", sola_phonepay: "Sola (phone)", stripe: "Stripe", bank: "Bank", other: "Other" };

/** The method's name: the Owner's own method by its name ("Paid by Venmo."), else the books' name. */
export function methodLabel(e: Pick<Entry, "method" | "notes">): string {
  const own = (e.method ?? "") === "other" ? /Paid by ([^.]+)\./.exec(e.notes ?? "")?.[1]?.trim() : null;
  // B-26: the Owner's name for the method (Settings, Wording, Bookkeeping words)
  if (e.method === "sola_phonepay" && phoneCardReportWord) return phoneCardReportWord; // BK-04
  return own || (METHOD_LABEL[e.method ?? ""] ? bookMethodName(e.method) : "") || e.method || "Other";
}
/** BK-04: the Owner's name for card payments by phone in the reports (Books Options), read with the report's lines. */
let phoneCardReportWord = "";
let overpaymentShown = "Overpayment (refund due)";
export async function loadPhoneCardWord() {
  try {
    const O = await import("@/lib/books-options");
    phoneCardReportWord = await O.phoneCardWordNow();
    overpaymentShown = await O.overpaymentNameNow(); // BK-08
  } catch {
    phoneCardReportWord = "";
    overpaymentShown = "Overpayment (refund due)";
  }
}
/** BK-08: a category as Bookkeeping shows it (the overpayment line by the Owner's chosen name; the entry never changes). */
export function categoryShown(c: string | null | undefined): string | null {
  return c === "Overpayment (refund due)" ? overpaymentShown : (c ?? null);
}

const RECEIVED = ["income", "deposit", "cancellation_fee", "refund"];
/** A line that is money a customer paid (or got back): moved money (Kept as cancellation fee) is not counted twice. */
const isReceived = (e: Entry) => RECEIVED.includes(e.kind) && e.category !== "Kept as cancellation fee" && !(e.kind === "cancellation_fee" && (e.ref ?? "").startsWith("cancel-fee:"));

export function paymentsReceived(entries: Entry[]) {
  return entries.filter(isReceived).map((e) => {
    const sign = e.kind === "refund" ? -1 : 1;
    return { id: e.id, date: e.entryDate, kind: e.kind, orderId: e.orderId, party: e.party, method: methodLabel(e), checkNo: e.checkNo, cents: sign * e.amountCents, rentalCents: sign * e.rentalCents, deliveryCents: sign * e.deliveryCents, servicesCents: sign * e.servicesCents, taxCents: sign * e.taxCents, tipCents: sign * e.tipCents, ref: e.ref, createdBy: e.createdBy ?? null };
  });
}

/** B-45: staff names by id, for "Recorded by". */
export async function recordedByNames(ids: (number | null | undefined)[]): Promise<Map<number, string>> {
  const want = [...new Set(ids.filter((x): x is number => x != null))];
  if (!want.length) return new Map();
  return new Map((await db.select({ id: schema.adminUsers.id, name: schema.adminUsers.name }).from(schema.adminUsers).where(inArray(schema.adminUsers.id, want))).map((u) => [u.id, u.name]));
}
/** B-45: the staff member, else where an automatic payment came from. */
export function recordedByLabel(p: { createdBy: number | null; method: string | null; ref?: string | null }, names: Map<number, string>): string {
  if (p.createdBy != null) return names.get(p.createdBy) ?? `Staff ${p.createdBy}`;
  const m = (p.method ?? "").toLowerCase();
  if (m.includes("phone")) return "Phone line";
  if (m.includes("sola")) return "Sola (online)";
  if (m.includes("stripe")) return "Stripe (online)";
  return "Automatic";
}

export function paymentsByMethod(entries: Entry[], group: "day" | "week" | "month" | "year" = "day") {
  const key = (d: string) => {
    if (group === "day") return d;
    if (group === "month") return d.slice(0, 7);
    if (group === "year") return d.slice(0, 4);
    const at = new Date(`${d}T12:00:00Z`);
    at.setUTCDate(at.getUTCDate() - at.getUTCDay()); // the week starts on Sunday
    return `Week of ${at.toISOString().slice(0, 10)}`;
  };
  const rows = new Map<string, { period: string; byMethod: Record<string, number>; refundsCents: number; netCents: number }>();
  for (const p of paymentsReceived(entries)) {
    const k = key(p.date);
    const r = rows.get(k) ?? { period: k, byMethod: {}, refundsCents: 0, netCents: 0 };
    if (p.kind === "refund") r.refundsCents += p.cents;
    else r.byMethod[p.method] = (r.byMethod[p.method] ?? 0) + p.cents;
    r.netCents += p.cents;
    rows.set(k, r);
  }
  const list = [...rows.values()].sort((a, b) => a.period.localeCompare(b.period));
  const methods = [...new Set(list.flatMap((r) => Object.keys(r.byMethod)))].sort((a, b) => (Object.values(METHOD_LABEL).indexOf(a) + 1 || 99) - (Object.values(METHOD_LABEL).indexOf(b) + 1 || 99) || a.localeCompare(b));
  return { methods, rows: list };
}

export async function buildBookReport(report: BookReport, from: string, to: string, group: "month" | "quarter" | "year" = "month", payGroup?: "day" | "week"): Promise<Sheet[]> {
  await (await import("@/lib/customer-words")).loadWords(); // B-26: the Owner's Bookkeeping words
  const entries = await entriesBetween(from, to);
  switch (report) {
    case "ledger":
      return [
        {
          name: "Ledger",
          header: ["#", "Date", "Type", "Category", "Party", "Method", "Check #", "Amount", "Rental", "Delivery", "Services", "Sales tax", "Tip", "Booking", "Invoice", "Bill", "Person", "County", "Tax exempt", "Ref", "Notes", "Source", "Corrects #"],
          rows: entries.map((e) => [e.id, e.entryDate, bookKindName(e.kind), categoryShown(e.category), e.party, e.method, e.checkNo, $(e.amountCents), $(e.rentalCents), $(e.deliveryCents), $(e.servicesCents), $(e.taxCents), $(e.tipCents), e.orderId, e.invoiceId, e.billId, e.personName, e.county, e.taxExempt ? "yes" : "", e.ref, e.notes, e.source, e.correctsId]),
        },
      ];
    case "discounts": {
      const d = await discountsGiven(from, to);
      return [
        { name: "Discounts given", header: ["Event date", "Booking", "List price total", "Offer", "Offer discount", "Price set by hand (change)", "Hand price reason", "Second day (50%, extra)", "Total discount"], rows: d.rows.map((r) => [r.eventDate, r.orderId, $(r.listCents), r.offer, $(r.offerCents), $(r.handCents), r.handReason, $(r.secondDayCents), $(r.totalCents)]) },
        { name: "By offer and month", header: ["Month", "Offer", "Bookings", "Discount"], rows: d.totals.map((t) => [t.month, t.name, t.count, $(t.cents)]) },
      ];
    }
    case "payouts":
      return [{ name: "Card money and the bank", header: ["Date", "Card company", "Payout or deposit", "Payments", "Refunds", "Fees", "Fees are", "Expected in the bank", "Bank received", "Matched", "Difference"], rows: (await payoutReconciliation(from, to)).map((r) => [r.date, r.provider, r.ref, $(r.grossCents), $(r.refundsCents), $(r.feesCents), r.feesEstimated ? "estimated" : "actual", $(r.expectedCents), r.bankCents == null ? null : $(r.bankCents), r.matched ? "yes" : "no", r.differenceCents == null ? null : $(r.differenceCents)]) }];
    case "to-collect": {
      const { STATUS_LABEL } = await import("@/lib/status-history");
      const c = await moneyToCollect();
      return [{ name: "Money still to collect", header: ["Event date", "Booking", "Customer", "Status", "Balance due", "On hold (not booked yet)"], rows: [...c.rows.map((r) => [r.eventDate, r.orderId, r.customer, STATUS_LABEL[r.status] ?? r.status, $(r.dueCents), r.onHold ? "yes" : ""]), ["Total booked", null, null, null, $(c.bookedCents), null], ["Total on hold", null, null, null, $(c.onHoldCents), null]] }];
    }
    case "refunds":
      return [{ name: "Refunds and voids", header: ["Date", "Type", "Booking", "Customer", "Amount", "Sales tax part", "Method", "Reason", "Who", "Final or added back", "Ref"], rows: (await refundsReport(entries)).map((r) => [r.date, r.type, r.orderId, r.customer, $(r.cents), $(r.taxCents), r.method, r.reason, r.who, r.balance, r.ref]) }];
    case "by-category": {
      const c = await incomeByCategory(entries, group, await fiscalStart());
      return [{ name: "Income by category", header: ["Category", ...c.periods, "Total"], rows: [...c.rows.map((r) => [categoryShown(r.name), ...c.periods.map((p) => $(r.byPeriod[p])), $(r.totalCents)]), ["Total", ...c.periods.map((p) => $(c.rows.reduce((t, r) => t + r.byPeriod[p], 0))), $(c.totalCents)]] }];
    }
    case "pnl": {
      const rows = pnl(entries, group, await fiscalStart());
      const cats = [...new Set(rows.flatMap((r) => Object.keys(r.expenses)))].sort();
      const X = await import("@/lib/books-dec4"); // Books #1 (Dec 4, 2026): percent of income, off to start
      return [
        X.withPnlPercent({
          name: "Profit and loss",
          header: ["Period", "Rental", "Delivery", "Services", "Tips", "Other income", "Deposits", "Cancellation fees", "Refunds", "Total income", ...cats, "Processor fees", "Staff and contractors", "Total expenses", "Net profit", "Sales tax collected (not income)"],
          rows: rows.map((r) => [r.period, $(r.rental), $(r.delivery), $(r.services), $(r.tips), $(r.otherIncome), $(r.deposits), $(r.cancellationFees), $(-r.refunds), $(r.totalIncome), ...cats.map((c) => $(r.expenses[c] ?? 0)), $(r.processorFees), $(r.contractors), $(r.totalExpenses), $(r.net), $(r.taxCollected)]),
        }, await X.pnlPercentMode()),
      ];
    }
    case "balance-sheet": {
      const b = await balanceSheet(to);
      return [
        {
          name: "Balance sheet",
          header: ["", `As of ${to}`],
          rows: [
            ["Assets", null],
            [`Cash${b.openingDate ? ` (opening balance ${b.openingDate} plus the books)` : " (from the books; set the opening balance in Settings)"}`, $(b.cash)],
            ...(b.openingDate ? [] : [[OPENING_NOT_SET, null]]),
            ["Customers owe (open invoices)", $(b.ar)],
            ["Equipment (book value)", $(b.equipment)],
            ["Total assets", $(b.assets)],
            ["Liabilities", null],
            ["Bills I owe", $(b.ap)],
            ["Sales tax collected, not yet paid", $(b.taxPayable)],
            ["Total liabilities", $(b.liabilities)],
            ["Equity", null],
            ["Owner's equity", $(b.equity)],
            ["Total liabilities and equity", $(b.liabilities + b.equity)],
          ],
        },
      ];
    }
    case "cashflow":
      return [{ name: "Cash flow", header: ["Month", "Money in", "Money out", "Net", "Running total"], rows: cashFlow(entries).map((r) => [r.month, $(r.moneyIn), $(r.moneyOut), $(r.net), $(r.running)]) }];
    case "by-item": {
      // Books #4 and #5 (Dec 4, 2026), off to start: costs split by expense category; the order by profit, margin or costs
      const X = await import("@/lib/books-dec4");
      const items = X.orderItems(await incomeByItem(entries), await X.byItemOrder());
      const split = await X.itemCostsByCategoryOn();
      const cats = split ? [...new Set(items.flatMap((r) => Object.keys(r.costsByCategory)))].sort() : [];
      const margin = (await X.byItemOrder()) === "margin";
      return [
        {
          name: "By item",
          header: ["Item", "Rentals", "List price total", "Second day (50% off)", "Discounts given", "Income", "Repairs", ...cats.map((c) => `Costs: ${c}`), "Purchase cost", "Profit", ...(margin ? ["Profit (% of income)"] : [])],
          rows: items.map((r) => [r.name, r.rentals, $(r.listCents), $(r.secondDayCents), $(r.discountCents), $(r.incomeCents), $(r.repairsCents), ...cats.map((c) => $(r.costsByCategory[c] ?? 0)), $(r.costCents), $(r.profitCents), ...(margin ? [X.pctOf(r.profitCents, r.incomeCents)] : [])]),
        },
      ];
    }
    case "tax-exempt": {
      const x = await taxExemptSales(from, to);
      return [
        {
          name: "Tax-exempt sales",
          header: ["Date paid", "Booking", "Organization", "Exempt number", "Amount", "County", "Certificate on file", "Form sent"],
          rows: [...x.rows.map((r) => [r.date, r.orderId, r.organization, r.exemptNumber ?? (r.orderId ? "Government purchase order or none" : ""), $(r.cents), r.county, r.certificateOnFile ? "Yes" : "No", r.formSent ?? ""]), ["Total", null, null, null, $(x.totalCents), null, null, null]],
        },
      ];
    }
    case "payments-received": {
      // Books deep check B-45 (Dec 3, 2026): who recorded each payment (automatic: the pay page, the phone line, Stripe)
      const list = paymentsReceived(entries);
      const who = await recordedByNames(list.map((p) => p.createdBy));
      return [
        {
          name: "Payments received",
          header: ["Date received", "Entry", "Type", "Booking", "Customer or party", "Method", "Check #", "Amount", "Rental", "Delivery", "Services", "Sales tax", "Tip", "Reference", "Recorded by"],
          rows: list.map((p) => [p.date, p.id, bookKindName(p.kind), p.orderId, p.party, p.method, p.checkNo, $(p.cents), $(p.rentalCents), $(p.deliveryCents), $(p.servicesCents), $(p.taxCents), $(p.tipCents), p.ref, recordedByLabel(p, who)]),
        },
      ];
    }
    case "by-method": {
      const g = group === "quarter" ? "month" : group;
      // B-32: the Payments tab downloads by day or week too
      const b = paymentsByMethod(entries, payGroup ?? (g === "month" || g === "year" ? g : "day"));
      return [{ name: "Payments by method", header: ["Period", ...b.methods, "Refunds", "Net"], rows: b.rows.map((r) => [r.period, ...b.methods.map((m) => $(r.byMethod[m] ?? 0)), $(r.refundsCents), $(r.netCents)]) }];
    }
    case "by-channel":
      return [{ name: "By channel", header: ["Channel", "Income (before sales tax)"], rows: (await incomeByChannel(entries)).map((r) => [r.channel, $(r.cents)]) }];
    case "expenses":
      return [{ name: "Expenses", header: ["Category", "Amount"], rows: expensesByCategory(entries).map((r) => [r.category, $(r.cents)]) }];
    case "aging": {
      // Deep check Nov 30 15:00 C16: as of the period's last day (a past period never lists later invoices or payments)
      const asOf = to < todayISO() ? to : undefined;
      const ar = await receivablesAging(to, asOf);
      const ap = await payablesAging(to, asOf);
      return [
        { name: "Receivables", header: ["Invoice", "Customer", "Issued", "Due", "Amount", "Paid", "Balance", "Aging"], rows: ar.map((i) => [i.id, i.customerName, i.issueDate, i.dueDate, $(i.amountCents), $(i.paidCents), $(i.balanceCents), i.bucket]) },
        { name: "Payables", header: ["Bill", "Vendor", "Bill date", "Due", "Amount", "Paid", "Balance", "Aging"], rows: ap.map((b) => [b.id, b.vendor, b.billDate, b.dueDate, $(b.amountCents), $(b.paidCents), $(b.balanceCents), b.bucket]) },
      ];
    }
    case "sales-tax": {
      const s = await salesTaxSummary(from, to);
      return [
        {
          name: "Sales tax",
          header: ["County", "Taxable sales", "Tax-exempt sales", "Non-taxable sales", "Sales tax collected"],
          rows: [...s.rows.map((r) => [r.county, $(r.taxableCents), $(r.exemptCents), $(r.nonTaxableCents), $(r.taxCents)]), ["Total", $(s.taxableCents), $(s.exemptCents), $(s.nonTaxableCents), $(s.taxCents)], ...(s.basis === "rental" ? [[TAX_BASIS_LABEL.rental, null, null, null, null]] : [])],
        },
        ...(s.nonTaxable.length ? [{ name: "Non-taxable sales", header: ["Date paid", "Booking", "Amount", "Why no tax"], rows: s.nonTaxable.map((n) => [n.date, n.orderId, $(n.cents), n.reason]) }] : []),
      ];
    }
    case "equipment": {
      const year = Number(to.slice(0, 4));
      return [
        {
          name: `Depreciation ${year}`,
          header: ["Item", "Purchased", "Qty", "Cost", "Life (years)", `Depreciation ${year}`, "Accumulated", "Book value", "Notes", "Sold or thrown away", "Amount received", "Gain or loss"],
          rows: (await depreciation(year)).map((q) => [q.name, q.purchaseDate, q.qty, $(q.totalCostCents), q.lifeYears, $(q.thisYearCents), $(q.accumulatedCents), $(q.bookValueCents), q.notes, q.disposedOn, q.disposedCents == null ? null : $(q.disposedCents), q.gainLossCents == null ? null : $(q.gainLossCents)]),
        },
      ];
    }
    case "1099": {
      const year = Number(to.slice(0, 4));
      return [{ name: `1099 ${year}`, header: ["Person", "Payments", "Total paid", `1099 needed (over $${threshold1099For(year, await booksSettings()) / 100})`], rows: (await people1099(year)).map((p) => [p.name, p.payments, $(p.cents), p.needs1099 ? "yes" : "no"]) }];
    }
    case "mileage": {
      const m = await mileageSummary(from, to);
      return [{ name: "Mileage", header: ["Date", "Vehicle", "Driver", "Miles", "Purpose", "Booking", "Notes"], rows: m.trips.map((t) => [t.tripDate, t.vehicle, t.driver, t.milesTenths / 10, t.purpose, t.orderId, t.notes]) }];
    }
  }
}

/** QuickBooks Online bank-transaction import (3 columns: Date, Description, Amount; money out negative). */
export function quickbooksCsv(entries: Entry[]) {
  const sign = (e: Entry) => (["income", "deposit", "cancellation_fee"].includes(e.kind) ? e.amountCents : -e.amountCents);
  const fmt = (d: string) => `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`;
  const desc = (e: Entry) => [KIND_LABEL[e.kind as EntryKind] ?? e.kind, e.category, e.party || e.personName, e.orderId ? `booking ${orderNumber(e.orderId)}` : null, e.checkNo ? `check ${e.checkNo}` : null].filter(Boolean).join(" - ");
  return [["Date", "Description", "Amount"], ...entries.map((e) => [fmt(e.entryDate), desc(e), (sign(e) / 100).toFixed(2)])];
}

/**
 * Books deep check B-18 (Dec 3, 2026): the QuickBooks account names (Bookkeeping, Settings, Books Options). The
 * defaults are the names the exports always used, so with nothing changed every file is byte for byte as before.
 */
export const QB_ACCOUNT_DEFAULTS = {
  "Bank account": "Checking",
  Rentals: "Rental Income",
  Delivery: "Rental Income",
  Services: "Rental Income",
  Tips: "Rental Income",
  Deposits: KIND_LABEL.deposit,
  "Cancellation fees": KIND_LABEL.cancellation_fee,
  Refunds: KIND_LABEL.refund,
  "Processor fees": KIND_LABEL.processor_fee,
  Staff: KIND_LABEL.contractor,
  "Sales tax": "Sales Tax Payable",
  "Uncategorized expense": "Uncategorized Expense",
  Discounts: "Discounts Given", // Q12: used only when "QuickBooks Discount Lines" is on
} as const;
export type QbAccounts = Record<keyof typeof QB_ACCOUNT_DEFAULTS, string>;

/** "Delivery: Delivery Income" per line; only the lines written change (null when a line is wrong). */
export function parseQbAccounts(raw: unknown): QbAccounts | null {
  const out: QbAccounts = { ...QB_ACCOUNT_DEFAULTS };
  const keys = Object.keys(QB_ACCOUNT_DEFAULTS) as (keyof QbAccounts)[];
  for (const line of String(raw ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^([^:]{1,40}):\s*(.{1,60})$/.exec(line);
    const k = m && keys.find((x) => x.toLowerCase() === m[1].trim().toLowerCase());
    const name = m?.[2].trim() ?? "";
    if (!k || !name || /[\t\r\n:]/.test(name)) return null;
    out[k] = name;
  }
  return out;
}

/** The lines of one entry: the bank side (+ money in) and each account it goes to (the opposite sign), merged by name. */
export function qbSplits(e: Entry, names: QbAccounts = { ...QB_ACCOUNT_DEFAULTS }, discountCents = 0) {
  const clean = (s: string | null | undefined) => (s ?? "").replace(/[\t\r\n]/g, " ");
  const inflow = ["income", "deposit", "cancellation_fee"].includes(e.kind);
  const sign = inflow ? 1 : -1;
  const bank = sign * e.amountCents;
  // Deep check Nov 30 15:00 C18: the sales tax in a payment or a refund goes to Sales Tax Payable, never to income
  const tax = (e.kind === "income" || e.kind === "refund") && (e.taxCents ?? 0) > 0 && (e.taxCents ?? 0) <= e.amountCents ? e.taxCents! : 0;
  const parts: [string, number][] = [];
  if (e.kind === "income") {
    const delivery = Math.max(0, e.deliveryCents ?? 0);
    const tips = Math.max(0, e.tipCents ?? 0);
    const services = Math.max(0, e.servicesCents ?? 0);
    const rest = e.amountCents - tax - delivery - tips - services;
    // Q12 (accountant tick): the booking's discount is shown as its own line: rentals at the full price, the discount as
    // a debit to Discounts Given (the money in the bank does not change)
    const d = Math.max(0, discountCents);
    if (rest >= 0) parts.push([names.Rentals, rest + d], [names.Delivery, delivery], [names.Services, services], [names.Tips, tips]);
    else parts.push([names.Rentals, e.amountCents - tax + d]); // parts that do not add up: all to rentals, as before
    if (d) parts.push([names.Discounts, -d]);
  } else {
    const acct = e.kind === "expense" ? clean(e.category) || names["Uncategorized expense"] : ({ deposit: names.Deposits, cancellation_fee: names["Cancellation fees"], refund: names.Refunds, processor_fee: names["Processor fees"], contractor: names.Staff } as Record<string, string>)[e.kind] ?? KIND_LABEL[e.kind as EntryKind] ?? e.kind;
    parts.push([acct, e.amountCents - tax]);
  }
  const merged = new Map<string, number>();
  for (const [a, c] of parts) if (c || !merged.size) merged.set(a, (merged.get(a) ?? 0) + c);
  const lines = [...merged].filter(([, c], i) => c || i === 0).map(([account, c]) => ({ account, cents: -sign * c }));
  if (tax) lines.push({ account: names["Sales tax"], cents: -sign * tax });
  return { bankAccount: names["Bank account"], bankCents: bank, lines };
}

/** QuickBooks Desktop IIF general journal: each entry as a transaction (bank account vs income/expense accounts). */
export function quickbooksIif(entries: Entry[], names?: QbAccounts, discounts?: Map<number, number>) {
  const lines = ["!TRNS\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tMEMO", "!SPL\tTRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tMEMO", "!ENDTRNS"];
  const clean = (s: string | null | undefined) => (s ?? "").replace(/[\t\r\n]/g, " ");
  for (const e of entries) {
    const d = `${e.entryDate.slice(5, 7)}/${e.entryDate.slice(8, 10)}/${e.entryDate.slice(0, 4)}`;
    const memo = clean(e.notes || `${KIND_LABEL[e.kind as EntryKind] ?? e.kind}${e.orderId ? ` booking ${orderNumber(e.orderId)}` : ""}`);
    const who = clean(e.party || e.personName);
    const s = qbSplits(e, names, discounts?.get(e.id) ?? 0);
    lines.push(`TRNS\tGENERAL JOURNAL\t${d}\t${s.bankAccount}\t${who}\t${(s.bankCents / 100).toFixed(2)}\t${memo}`);
    for (const l of s.lines) lines.push(`SPL\tGENERAL JOURNAL\t${d}\t${l.account}\t${who}\t${(l.cents / 100).toFixed(2)}\t${memo}`);
    lines.push("ENDTRNS");
  }
  return lines.join("\r\n") + "\r\n";
}

/** B-18: a journal for QuickBooks Online's journal import (Excel): Journal No, Date, Account, Debits, Credits, Description, Name. */
export function quickbooksJournalRows(entries: Entry[], names?: QbAccounts, discounts?: Map<number, number>) {
  const fmt = (d: string) => `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`;
  const rows: (string | number | null)[][] = [];
  for (const e of entries) {
    const s = qbSplits(e, names, discounts?.get(e.id) ?? 0);
    const desc = (e.notes || `${KIND_LABEL[e.kind as EntryKind] ?? e.kind}${e.orderId ? ` booking ${orderNumber(e.orderId)}` : ""}`).replace(/[\r\n]/g, " ");
    const who = e.party || e.personName || "";
    for (const [account, cents] of [[s.bankAccount, s.bankCents] as [string, number], ...s.lines.map((l) => [l.account, l.cents] as [string, number])]) {
      if (!cents) continue;
      rows.push([`B${e.id}`, fmt(e.entryDate), account, cents > 0 ? cents / 100 : null, cents < 0 ? -cents / 100 : null, desc, who]);
    }
  }
  return { header: ["Journal No", "Date", "Account", "Debits", "Credits", "Description", "Name"], rows };
}

/**
 * Q12 (built, Abraham's choice; needs the accountant's tick): Books Options "QuickBooks Discount Lines". Empty (today):
 * the QuickBooks files show what was paid, as before. On: a booking's offer discount is its own line on the booking's
 * first payment (rentals at the full price, the discount to Discounts Given). Returns entry id -> discount cents, only
 * for entries in this file; empty when the option is off.
 */
export async function qbDiscounts(entries: Entry[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  if ((await (await import("@/lib/books-options")).booksOptionNow("booksQbDiscountLines")) !== "on") return out;
  const orderIds = [...new Set(entries.filter((e) => e.kind === "income" && e.orderId).map((e) => e.orderId!))];
  if (!orderIds.length) return out;
  const disc = new Map((await db.select({ id: schema.orders.id, d: schema.orders.offerDiscountCents }).from(schema.orders).where(inArray(schema.orders.id, orderIds))).filter((o) => o.d > 0).map((o) => [o.id, o.d]));
  if (!disc.size) return out;
  const firsts = await db.select({ id: schema.bookEntries.id, orderId: schema.bookEntries.orderId, date: schema.bookEntries.entryDate }).from(schema.bookEntries).where(and(inArray(schema.bookEntries.orderId, [...disc.keys()]), eq(schema.bookEntries.kind, "income"), sql`${schema.bookEntries.correctsId} IS NULL`));
  const first = new Map<number, { id: number; date: string }>();
  for (const f of firsts) {
    const cur = first.get(f.orderId!);
    if (!cur || f.date < cur.date || (f.date === cur.date && f.id < cur.id)) first.set(f.orderId!, { id: f.id, date: f.date });
  }
  const inFile = new Set(entries.map((e) => e.id));
  for (const [orderId, f] of first) if (inFile.has(f.id)) out.set(f.id, disc.get(orderId)!);
  return out;
}

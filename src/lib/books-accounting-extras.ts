import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books register rows A776, A779, A781 (Complete Rental System, Appendix A; proof pass, Dec 3, 2026). Free downloads
 * for the accountant, each a Books Option, Off to start; the books and the QuickBooks files stay exactly as today.
 *  - A776 "Income Account by Category": the Owner's lines (Category: Account). The download shows each booking
 *    payment's rental part split over those accounts by the booking's items (unlisted categories stay on Rentals).
 *  - A779 "Purchase Orders in the Accounting Download": the purchase orders in Books Records (not money in the books:
 *    the bill is what posts), with number, vendor, items, amount, status and the bill that filled it.
 *  - A781 "Tax Overrides Flagged": booking payments whose sales tax was set aside (a tax-exempt booking or entry, or a
 *    taxable booking with no tax), so the accountant sees them before the files go to QuickBooks.
 * Nothing is sent anywhere; a live sync is paid and waits on Abraham's yes (D1).
 */
const opt = async (k: "booksIncomeByCategory" | "booksPoExport" | "booksTaxOverrideFlag") => (await import("@/lib/books-options")).booksOptionNow(k);

export function parseCategoryAccounts(v: string): { map: Map<string, string>; error: string | null } {
  const map = new Map<string, string>();
  for (const line of v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
    const m = /^([^:]{1,60}):\s*([^:\t]{1,60})$/.exec(line);
    if (!m) return { map: new Map(), error: `Write each line like Bounce Houses: Bounce House Income. Not understood: ${line.slice(0, 40)}` };
    map.set(m[1].trim().toLowerCase(), m[2].trim());
  }
  return map.size > 40 ? { map: new Map(), error: "Up to 40 lines." } : { map, error: null };
}

/** A776: booking payments' rental part by income account (null while off). */
export async function incomeByAccount(from: string, to: string) {
  const raw = await opt("booksIncomeByCategory");
  if (!raw.trim()) return null;
  const { map } = parseCategoryAccounts(raw);
  const { entriesBetween, qbSplits, parseQbAccounts } = await import("@/lib/books-reports");
  const { booksOptionNow } = await import("@/lib/books-options");
  const names = parseQbAccounts(await booksOptionNow("booksQuickbooksAccounts")) ?? undefined;
  const entries = (await entriesBetween(from, to)).filter((e) => e.kind === "income" && e.orderId);
  const ids = [...new Set(entries.map((e) => e.orderId!))];
  const items = ids.length
    ? await db.select({ orderId: schema.orderItems.orderId, qty: schema.orderItems.qty, unit: schema.orderItems.unitPriceCents, category: schema.categories.name }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).innerJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId)).where(inArray(schema.orderItems.orderId, ids))
    : [];
  const rows: { entryId: number; date: string; orderId: number; account: string; cents: number }[] = [];
  for (const e of entries) {
    const s = qbSplits(e, names);
    const rentalsAccount = names?.Rentals ?? "Rental Income";
    const rental = -(s.lines.find((l) => l.account === rentalsAccount)?.cents ?? 0);
    if (!rental) continue;
    const mine = items.filter((i) => i.orderId === e.orderId);
    const total = mine.reduce((t, i) => t + i.qty * i.unit, 0);
    const byAcct = new Map<string, number>();
    if (!total) byAcct.set(rentalsAccount, rental);
    for (const i of mine) {
      const a = map.get(i.category.trim().toLowerCase()) ?? rentalsAccount;
      byAcct.set(a, (byAcct.get(a) ?? 0) + (rental * i.qty * i.unit) / total);
    }
    // whole cents, the last account takes the rounding so the parts add up to the rental part
    const list = [...byAcct.entries()].map(([a, c]) => ({ a, c: Math.round(c) }));
    list[list.length - 1].c += rental - list.reduce((t, x) => t + x.c, 0);
    for (const x of list) rows.push({ entryId: e.id, date: e.entryDate, orderId: e.orderId!, account: x.a, cents: x.c });
  }
  return rows;
}

/** A779: purchase orders for the accounting download (null while off). An undated purchase order counts on the day it
 *  was entered; the bill that filled it is found through Bill Lines (the bill's purchase order number). */
export async function purchaseOrdersExport(from: string, to: string) {
  if ((await opt("booksPoExport")) !== "on") return null;
  const day = (r: { startsOn: string | null; createdAt: Date }) => r.startsOn ?? r.createdAt.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const pos = (await db.select().from(schema.bookRecords).where(eq(schema.bookRecords.kind, "purchase_order"))).filter((p) => day(p) >= from && day(p) <= to);
  const bills = new Map<string, string[]>();
  for (const b of await db.select({ details: schema.bookRecords.details }).from(schema.bookRecords).where(eq(schema.bookRecords.kind, "bill_lines"))) {
    const n = (b.details.poNumber ?? "").trim().toLowerCase();
    if (n) bills.set(n, [...(bills.get(n) ?? []), b.details.billId]);
  }
  return pos
    .sort((a, b) => day(a).localeCompare(day(b)) || a.id - b.id)
    .map((p) => ({ number: p.details.number ?? "", date: day(p), vendor: p.details.vendorName || p.title, items: p.details.items ?? "", amountCents: p.amountCents, status: p.status, bill: (bills.get((p.details.number ?? "").trim().toLowerCase()) ?? []).map((id) => `Bill ${id}`).join(", ") }));
}

/** A781: booking payments whose sales tax was set aside (null while off). */
export async function taxOverrides(from: string, to: string) {
  if ((await opt("booksTaxOverrideFlag")) !== "on") return null;
  const { entriesBetween } = await import("@/lib/books-reports");
  const entries = (await entriesBetween(from, to)).filter((e) => e.kind === "income");
  const ids = [...new Set(entries.map((e) => e.orderId).filter((x): x is number => !!x))];
  const orders = ids.length ? await db.select({ id: schema.orders.id, exempt: schema.orders.taxExempt, number: schema.orders.exemptNumber, tax: schema.orders.taxCents, subtotal: schema.orders.subtotalCents }).from(schema.orders).where(inArray(schema.orders.id, ids)) : [];
  const byId = new Map(orders.map((o) => [o.id, o]));
  const out: { entryId: number; date: string; orderId: number | null; amountCents: number; why: string }[] = [];
  for (const e of entries) {
    const o = e.orderId ? byId.get(e.orderId) : undefined;
    const why = o?.exempt ? `Tax-exempt booking${o.number ? ` (${o.number})` : ""}` : e.taxExempt ? "Entry marked tax exempt" : o && o.subtotal > 0 && o.tax === 0 ? "Taxable booking with no sales tax" : "";
    if (why) out.push({ entryId: e.id, date: e.entryDate, orderId: e.orderId ?? null, amountCents: e.amountCents, why });
  }
  return out;
}

/** A769: items going out (event date) and coming back (pickup date) each day, for bookings that are on. */
export async function fulfillmentRows(from: string, to: string) {
  const ACTIVE: string[] = ["PENDING_PAYMENT", "CONFIRMED", "DELIVERED", "PICKED_UP"];
  const { or } = await import("drizzle-orm");
  const orders = await db.select({ id: schema.orders.id, out: schema.orders.eventDate, back: schema.orders.pickupDate, status: schema.orders.status }).from(schema.orders).where(or(and(gte(schema.orders.eventDate, from), lte(schema.orders.eventDate, to)), and(gte(schema.orders.pickupDate, from), lte(schema.orders.pickupDate, to))));
  const live = orders.filter((o) => ACTIVE.includes(o.status));
  const ids = live.map((o) => o.id);
  const items = ids.length ? await db.select({ orderId: schema.orderItems.orderId, qty: schema.orderItems.qty, name: schema.products.name }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).where(inArray(schema.orderItems.orderId, ids)) : [];
  const acc = new Map<string, { day: string; move: string; item: string; qty: number; bookings: Set<number> }>();
  const add = (day: string | null, move: string, i: { orderId: number; qty: number; name: string }) => {
    if (!day || day < from || day > to) return;
    const k = `${day}|${move}|${i.name}`;
    const a = acc.get(k) ?? { day, move, item: i.name, qty: 0, bookings: new Set<number>() };
    a.qty += i.qty;
    a.bookings.add(i.orderId);
    acc.set(k, a);
  };
  const byId = new Map(live.map((o) => [o.id, o]));
  for (const i of items) {
    const o = byId.get(i.orderId)!;
    add(o.out, "Going out", i);
    add(o.back, "Coming back", i);
  }
  return [...acc.values()].map((a) => ({ day: a.day, move: a.move, item: a.item, qty: a.qty, bookings: a.bookings.size })).sort((a, b) => a.day.localeCompare(b.day) || b.move.localeCompare(a.move) || a.item.localeCompare(b.item));
}

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Books Spec P4-12 and P5-2 (Abraham, Dec 3, 2026): profit by customer, channel, staff member who placed the booking,
 * offer (promotion), season and item category. Books Options, "Profit By": "" (today) not shown; "on": Bookkeeping,
 * Reports has a Profit By card with a choice of what to group by. Built on Profit per Event (the same rules: each
 * booking with its event in the dates, not cancelled; its money in the books less refunds, before sales tax and tips;
 * only costs entered with its booking number). A booking with items in several categories counts under the category
 * with the most list price (said on the card). Profit by item is the By Item report; by booking is Profit per Event;
 * by location waits for question Q18 (one location today).
 */
export const PROFIT_DIMENSIONS = { customer: "Customer", channel: "Channel", staff: "Placed By", promotion: "Offer", season: "Season", category: "Item Category" } as const;
export type ProfitDimension = keyof typeof PROFIT_DIMENSIONS;
export const isDimension = (v: unknown): v is ProfitDimension => typeof v === "string" && Object.prototype.hasOwnProperty.call(PROFIT_DIMENSIONS, v);

export async function profitByOn(): Promise<boolean> {
  return (await (await import("@/lib/books-options")).booksOptionNow("booksProfitBy")) === "on";
}

export type ProfitRow = { name: string; bookings: number; incomeCents: number; costCents: number; profitCents: number };

const CHANNEL: Record<string, string> = { PHONE: "Phone", POS: "Admin", WEB: "Website" };

/** The category with the most list price on each booking (ties: the name first in the alphabet). */
async function mainCategories(orderIds: number[]): Promise<Map<number, string>> {
  if (!orderIds.length) return new Map();
  const rows = await db
    .select({ orderId: schema.orderItems.orderId, qty: schema.orderItems.qty, unit: schema.orderItems.unitPriceCents, categoryId: schema.products.categoryId })
    .from(schema.orderItems)
    .innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
    .where(inArray(schema.orderItems.orderId, orderIds));
  const cats = new Map((await db.select({ id: schema.categories.id, name: schema.categories.name }).from(schema.categories)).map((c) => [c.id, c.name]));
  const sums = new Map<number, Map<string, number>>();
  for (const r of rows) {
    const name = (r.categoryId != null ? cats.get(r.categoryId) : null) ?? "No category";
    const m = sums.get(r.orderId) ?? new Map<string, number>();
    m.set(name, (m.get(name) ?? 0) + r.qty * r.unit);
    sums.set(r.orderId, m);
  }
  return new Map([...sums].map(([id, m]) => [id, [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]]));
}

export async function profitBy(dim: ProfitDimension, from: string, to: string): Promise<{ rows: ProfitRow[]; total: ProfitRow }> {
  const { jobCostReport } = await import("@/lib/books-more-reports");
  const jc = await jobCostReport(from, to);
  const ids = jc.rows.map((r) => r.orderId);
  const orders = new Map(ids.length ? (await db.select({ id: schema.orders.id, channel: schema.orders.channel, by: schema.orders.createdByName, role: schema.orders.createdByRole, offer: schema.orders.offerNote, offerCents: schema.orders.offerDiscountCents }).from(schema.orders).where(inArray(schema.orders.id, ids))).map((o) => [o.id, o]) : []);
  const cats = dim === "category" ? await mainCategories(ids) : new Map<number, string>();
  const { seasonOf } = dim === "season" ? await import("@/lib/books-seasons") : { seasonOf: (_: string) => "" };
  const keyOf = (r: (typeof jc.rows)[number]): string => {
    const o = orders.get(r.orderId);
    switch (dim) {
      case "customer":
        return r.customer || "No customer";
      case "channel":
        return o ? (CHANNEL[o.channel] ?? o.channel) : "Unknown";
      case "staff":
        return o?.by || (o?.role === "owner" ? "Owner" : o?.channel === "PHONE" ? "Phone line" : o?.channel === "WEB" ? "Website" : "Not recorded");
      case "promotion":
        return o?.offer?.trim() && (o.offerCents ?? 0) !== 0 ? o.offer.trim() : "No offer";
      case "season":
        return seasonOf(r.eventDate);
      case "category":
        return cats.get(r.orderId) ?? "No items";
    }
  };
  const m = new Map<string, ProfitRow>();
  for (const r of jc.rows) {
    const k = keyOf(r);
    const x = m.get(k) ?? { name: k, bookings: 0, incomeCents: 0, costCents: 0, profitCents: 0 };
    x.bookings++;
    x.incomeCents += r.incomeCents;
    x.costCents += r.expenseCents + r.contractorCents + r.feeCents;
    x.profitCents += r.profitCents;
    m.set(k, x);
  }
  const rows = [...m.values()].sort((a, b) => b.profitCents - a.profitCents || a.name.localeCompare(b.name));
  return { rows, total: { name: "Total", bookings: jc.rows.length, incomeCents: jc.incomeCents, costCents: jc.costCents, profitCents: jc.profitCents } };
}

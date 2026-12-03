import { inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * New plan WF-6-8 (Website-First p.7, Dec 3, 2026): two money rules, each behind its own Owner switch (default Off = as
 * today), with the amounts set by the Owner in dollars:
 * - free delivery when the rentals come to at least an amount (freeDeliveryOverOn, freeDeliveryOverDollars), applied in
 *   the one delivery price every channel uses (src/lib/delivery-flat.ts), so the phone, the payment link and New Booking
 *   always match;
 * - a minimum order (minOrderOn, minOrderDollars) on New Booking: staff are told the rentals are under it and the order
 *   is not booked. The phone line and the website are not changed by it (they would need words Abraham approves).
 */
type Exec = Pick<typeof db, "select">;

/** Dollars typed by the Owner ("150", "$150.50") in cents, or null when empty or not an amount. */
export function dollarsToCents(raw: unknown): number | null {
  const t = String(raw ?? "").trim().replace(/^\$/, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** The rentals' price (catalog prices times quantities). */
export async function rentalsCents(lines: { productId: number; qty: number }[], exec: Exec = db): Promise<number> {
  const ids = [...new Set(lines.filter((l) => l.qty > 0).map((l) => l.productId))];
  if (!ids.length) return 0;
  const rows = await exec.select({ id: schema.products.id, price: schema.products.priceCents }).from(schema.products).where(inArray(schema.products.id, ids));
  const price = new Map(rows.map((r) => [r.id, r.price]));
  return lines.reduce((n, l) => n + (l.qty > 0 ? (price.get(l.productId) ?? 0) * l.qty : 0), 0);
}

/** The free-delivery amount while the switch is on, else null. */
export function freeDeliveryOver(s: Record<string, unknown>): number | null {
  if (s.freeDeliveryOverOn !== true) return null;
  const c = dollarsToCents(s.freeDeliveryOverDollars);
  return c && c > 0 ? c : null;
}

/** Staff words when New Booking's rentals are under the minimum (switch on), else null. */
export function minOrderProblem(s: Record<string, unknown>, itemsCents: number): string | null {
  if (s.minOrderOn !== true) return null;
  const min = dollarsToCents(s.minOrderDollars);
  if (!min || itemsCents >= min) return null;
  const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  return `Not booked. The rentals come to ${money(itemsCents)}; the minimum order is ${money(min)}.`;
}

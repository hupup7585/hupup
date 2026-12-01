import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { taxOn } from "@/lib/pricing";

/**
 * Setup on the pay page (Abraham, Dec 1, 2026, 1:45 PM ET, via Hark: "add on the website, on the booking page, an option
 * to charge for setup"). The price and name are the Owner's Setup service in Admin > Services (built Nov 30 for Edit
 * Order): no price is set in code. With no active Setup service (or one at $0) the option is not shown at all.
 *
 * When the customer ticks it, one Setup line is put on the first rental day still waiting for payment, as an order
 * service (the same as staff adding it in Edit Order): its own line on the pay page, the card page amount, the paid
 * confirmation, texts, emails, the invoice and the Admin order page; taxed with the rentals and delivery when the Owner's
 * Setup service is taxable (one sales tax on rentals + delivery + taxable services), and charged in the same payment.
 * Unticked again before paying: the line comes off (only a line put there by this page and not yet paid for).
 */
export const SETUP_NOTE = "Chosen by the customer on the pay page";

export type SetupService = { id: number; name: string; priceCents: number; additionalCents: number | null; taxable: boolean };

/**
 * Setup's price for an order (Abraham, Dec 1, 2026, 3:49 PM ET: "$90 for first and $35 for additional"): the Services
 * price for the first item, plus the service's "Additional item price" for each additional item (blank = no extra).
 * 1 item $90; 2 items $90 + $35 = $125; 3 items $160. Items = the order's rental items, counted by quantity.
 */
export function setupPriceFor(s: Pick<SetupService, "priceCents" | "additionalCents">, items: number): number {
  const n = Math.max(1, Math.floor(items || 0));
  return s.priceCents + (n - 1) * (s.additionalCents ?? 0);
}

/** How many rental items an order has (by quantity), for Setup's price. */
export async function orderItemCount(orderId: number, exec: Pick<typeof db, "select"> = db): Promise<number> {
  const rows = await exec.select({ qty: schema.orderItems.qty }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  return rows.reduce((n, r) => n + r.qty, 0);
}

/** The Owner's Setup service: active, a price above $0, named with "setup" (the first in the Owner's order). */
export async function setupService(exec: Pick<typeof db, "select"> = db): Promise<SetupService | null> {
  const rows = await exec.select().from(schema.serviceCatalog).where(eq(schema.serviceCatalog.active, true));
  const match = rows
    .filter((r) => /\bset\s*-?\s*up\b/i.test(r.name) && r.priceCents > 0)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)[0];
  return match ? { id: match.id, name: match.name.trim(), priceCents: match.priceCents, additionalCents: match.additionalPriceCents && match.additionalPriceCents > 0 ? match.additionalPriceCents : null, taxable: match.taxable } : null;
}

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/** The checkbox's words: the service name exactly as set in Admin, and its price for this many items (no other words). */
export const setupLabel = (s: Pick<SetupService, "name" | "priceCents" | "additionalCents">, items = 1) => `${s.name} ${money(setupPriceFor(s, items))}`;

/**
 * Puts the Setup line on (wanted) or takes this page's unpaid Setup line off (not wanted), then brings the order's tax and
 * total in step. One Setup line at most; a line staff added in Admin is never touched. Returns whether the order changed.
 */
export async function applySetupChoice(orderId: number, wanted: boolean): Promise<boolean> {
  const s = await setupService();
  return db.transaction(async (tx) => {
    const ours = await tx
      .select()
      .from(schema.orderServices)
      .where(and(eq(schema.orderServices.orderId, orderId), eq(schema.orderServices.note, SETUP_NOTE), isNull(schema.orderServices.lockedAt)));
    const { syncServiceTotals } = await import("@/lib/order-services");
    const history = (reason: string) => tx.insert(schema.orderStatusHistory).values({ orderId, fromStatus: null, toStatus: "PENDING_PAYMENT", userId: null, reason });
    if (!wanted || !s) {
      if (!ours.length) return false;
      for (const r of ours) await tx.delete(schema.orderServices).where(eq(schema.orderServices.id, r.id));
      await syncServiceTotals(tx, orderId);
      await tx.insert(schema.auditLog).values({ action: "order.setup_removed_on_pay_page", entityType: "order", entityId: String(orderId), before: ours.map((r) => ({ name: r.name, amountCents: r.amountCents })) as never });
      await history(`Service removed: ${ours[0].name} ${money(ours[0].amountCents)} by the customer on the pay page`);
      return true;
    }
    // the price for this order's items (first + each additional); already on at that price: nothing to do; a price
    // changed in Admin since: the line follows it
    const cents = setupPriceFor(s, await orderItemCount(orderId, tx));
    if (ours.length === 1 && ours[0].name === s.name && ours[0].amountCents === cents && ours[0].taxable === s.taxable) return false;
    for (const r of ours) await tx.delete(schema.orderServices).where(eq(schema.orderServices.id, r.id));
    await tx.insert(schema.orderServices).values({ orderId, name: s.name, amountCents: cents, taxable: s.taxable, note: SETUP_NOTE, showNoteOnReceipt: false, createdBy: null });
    await syncServiceTotals(tx, orderId);
    await tx.insert(schema.auditLog).values({ action: "order.setup_added_on_pay_page", entityType: "order", entityId: String(orderId), after: { name: s.name, amountCents: cents, taxable: s.taxable } as never });
    await history(`Service added: ${s.name} ${money(cents)}${s.taxable ? " (taxable)" : ""} by the customer on the pay page`);
    return true;
  });
}

/**
 * New booking's live total with Setup (Abraham, Dec 1, 2026): the quote plus the Setup price, and the sales tax it adds
 * when the service is taxable (one tax on rentals + delivery + Setup, as the saved order). No address priced yet: the
 * Setup line is shown and the total waits, as for delivery.
 */
export function quoteWithSetup<T extends { subtotalCents: number; deliveryCents: number | null; taxCents: number | null; taxPercent: number | null; totalCents: number | null }>(q: T, s: SetupService, items = 1): T & { setup: { name: string; cents: number } } {
  const price = setupPriceFor(s, items);
  const setup = { name: s.name, cents: price };
  if (q.totalCents === null || q.taxCents === null) return { ...q, setup };
  const base = q.subtotalCents + (q.deliveryCents ?? 0);
  const pct = String(q.taxPercent ?? 0);
  const addTax = s.taxable ? taxOn(base + price, pct) - taxOn(base, pct) : 0;
  return { ...q, setup, taxCents: q.taxCents + addTax, totalCents: q.totalCents + price + addTax };
}

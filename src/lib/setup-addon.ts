import { and, eq, inArray, isNull } from "drizzle-orm";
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
/** The same Setup line chosen on the phone (Phone Line session's report, Dec 1, 2026): its own note and history words. */
export const SETUP_NOTE_PHONE = "Chosen by the customer on the phone";
/** Where the customer chose Setup: the pay page (as before) or the phone. */
export type SetupFrom = "pay_page" | "phone";
const SETUP_NOTES = [SETUP_NOTE, SETUP_NOTE_PHONE];
/** A Setup line the customer chose (on the pay page or on the phone), never one staff added in Admin. */
export const isCustomerSetupNote = (note: string | null | undefined) => SETUP_NOTES.includes(note ?? "");

export type SetupService = { id: number; name: string; priceCents: number; additionalCents: number | null; outsideKjExtraCents?: number | null; taxable: boolean };

/**
 * Setup's price for an order (Abraham, Dec 1, 2026, 3:49 PM ET: "$90 for first and $35 for additional"): the Services
 * price for the first item, plus the service's "Additional item price" for each additional item (blank = no extra).
 * 1 item $90; 2 items $90 + $35 = $125; 3 items $160. Items = the order's rental items, counted by quantity.
 * Outside Kiryas Joel (Abraham, Dec 1, 2026, 3:53 PM ET) the first item costs the service's "Outside KJ extra" more
 * ($15: $105, $140, $175); additional items stay the same. No address yet = the Kiryas Joel price.
 */
export function setupPriceFor(s: Pick<SetupService, "priceCents" | "additionalCents"> & { outsideKjExtraCents?: number | null }, items: number, inKj = true): number {
  const n = Math.max(1, Math.floor(items || 0));
  return s.priceCents + (inKj ? 0 : s.outsideKjExtraCents ?? 0) + (n - 1) * (s.additionalCents ?? 0);
}

/**
 * Is this delivery address in Kiryas Joel, by the same check as the delivery price (the delivery map's local area; the
 * town names before the map is loaded)? No address yet: counted as Kiryas Joel, as Abraham asked.
 */
export async function setupInKj(address: string | null | undefined): Promise<boolean> {
  if (!address?.trim()) return true;
  const { getSettings } = await import("@/lib/settings");
  const { deliveryQuote } = await import("@/lib/delivery-areas");
  const q = await deliveryQuote(address, (await getSettings()) as never).catch(() => null);
  return Boolean(q && q.ok && q.kind === "local");
}

/** The order's delivery address (its own, else the customer's), for Setup's area price. */
export async function orderAddress(orderId: number, exec: Pick<typeof db, "select"> = db): Promise<string | null> {
  const [o] = await exec.select({ address: schema.orders.deliveryAddress, customerId: schema.orders.customerId }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (o?.address) return o.address;
  if (!o?.customerId) return null;
  const [c] = await exec.select({ address: schema.customers.address }).from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1);
  return c?.address ?? null;
}

/**
 * How many items an order has (by quantity), for Setup's price. Pricing audit PA-22: the Owner's count rule ("all" =
 * every item, today; "rentalsOnly"; "perItemTick" = the items the customer ticks, a screen still to be built). With
 * `more`, the items of those other days count too (the "perOrder" days rule).
 */
export async function orderItemCount(orderId: number, exec: Pick<typeof db, "select"> = db, more: number[] = []): Promise<number> {
  const ids = [...new Set([orderId, ...more])];
  const rows = await exec
    .select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty, catId: schema.categories.id, cat: schema.categories.name })
    .from(schema.orderItems)
    .leftJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
    .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(inArray(schema.orderItems.orderId, ids));
  const { setupItemCount, paChoice } = await import("@/lib/pa-options");
  const [rule] = await exec.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, "setupCountRule")).limit(1);
  const mode = paChoice("setupCountRule", { setupCountRule: rule?.value });
  if (mode === "all") return rows.reduce((n, r) => n + r.qty, 0);
  const { parseItemTypes, categoryKind } = await import("@/lib/item-types");
  const [t] = await exec.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, "itemTypes")).limit(1);
  const types = parseItemTypes(t?.value);
  const RENTAL = new Set(["jumping_balloon", "laser_tag", "laser_addons", "paddle_boat"]);
  return setupItemCount(rows.map((r) => ({ productId: r.productId, qty: r.qty, rental: RENTAL.has(categoryKind({ id: Number(r.catId ?? 0), name: r.cat ?? "" }, types)) })), mode);
}

/**
 * PA-22: which days get a Setup line, and whose items each line counts. "firstUnpaidDay" (today): one line on the first
 * day, its own items. "perDay": a line on every day. "perOrder": one line on the first day counting every day's items.
 */
export async function setupTargets(dayIds: number[], exec: Pick<typeof db, "select"> = db): Promise<{ orderId: number; countIds: number[] }[]> {
  if (!dayIds.length) return [];
  const { paChoice } = await import("@/lib/pa-options");
  const [r] = await exec.select({ value: schema.appSettings.value }).from(schema.appSettings).where(eq(schema.appSettings.key, "setupDaysRule")).limit(1);
  const mode = paChoice("setupDaysRule", { setupDaysRule: r?.value });
  if (mode === "perDay") return dayIds.map((id) => ({ orderId: id, countIds: [] }));
  if (mode === "perOrder") return [{ orderId: dayIds[0], countIds: dayIds.slice(1) }];
  return [{ orderId: dayIds[0], countIds: [] }];
}

/** The Owner's Setup service: active, a price above $0, named with "setup" (the first in the Owner's order). */
export async function setupService(exec: Pick<typeof db, "select"> = db): Promise<SetupService | null> {
  const rows = await exec.select().from(schema.serviceCatalog).where(eq(schema.serviceCatalog.active, true));
  const match = rows
    .filter((r) => isSetupName(r.name) && r.priceCents > 0)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)[0];
  if (!match) return null;
  const base = { id: match.id, name: match.name.trim(), priceCents: match.priceCents, additionalCents: match.additionalPriceCents && match.additionalPriceCents > 0 ? match.additionalPriceCents : null, outsideKjExtraCents: match.outsideKjExtraCents && match.outsideKjExtraCents > 0 ? match.outsideKjExtraCents : null, taxable: match.taxable };
  return withSetupOptions(base, await setupSettings()); // AD-01
}

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/**
 * Deep check AD-01 (Abraham, Dec 2, 2026, 6:55 PM ET: "Make for now setup $150"). Admin options, all off by default
 * (today's $90 first item, $35 each additional, $15 more outside Kiryas Joel, from Admin > Services):
 * - setupTempPrice: a Setup price for everyone (e.g. "150"); empty = the Services price as today.
 * - setupTempUntil: until when ("2026-12-10" through that day, or "2026-12-10T18:00", Eastern); empty = until changed back.
 *   After it, the Services price comes back by itself.
 * - setupPriceMode: "tiered" (first item + each additional, as today) or "flat" (one price whatever the item count).
 * A line already on an order keeps its amount (as today); only new Setup lines use the price.
 */
export type SetupPriceSettings = { setupTempPrice?: unknown; setupTempUntil?: unknown; setupPriceMode?: unknown };
export const isSetupName = (name: string) => /\bset\s*-?\s*up\b/i.test(name);

function easternNow(now: Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Is the temporary Setup price on now? (a price is set, and its end, if any, has not passed) */
export function setupTempActive(st: SetupPriceSettings, now = new Date()): number | null {
  const dollars = Number(String(st.setupTempPrice ?? "").replace(/[$,\s]/g, ""));
  if (!String(st.setupTempPrice ?? "").trim() || !Number.isFinite(dollars) || dollars <= 0 || dollars > 100000) return null;
  const until = String(st.setupTempUntil ?? "").trim();
  if (until) {
    const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?$/.exec(until);
    if (!m) return null; // an end that is not a real date: not used (the Services price stays)
    const end = m[2] ? `${m[1]}T${m[2]}` : `${m[1]}T23:59`;
    if (easternNow(now) > end) return null;
  }
  return Math.round(dollars * 100);
}

/** The Setup service's numbers after the Admin options above (a service not named Setup is returned as it is). */
export function withSetupOptions<T extends { name: string; priceCents: number; additionalCents?: number | null; outsideKjExtraCents?: number | null }>(s: T, st: SetupPriceSettings, now = new Date()): T {
  if (!isSetupName(s.name)) return s;
  const temp = setupTempActive(st, now);
  const out = { ...s, priceCents: temp ?? s.priceCents };
  if (st.setupPriceMode === "flat") out.additionalCents = null;
  return out;
}

async function setupSettings(): Promise<SetupPriceSettings> {
  try {
    return (await (await import("@/lib/settings")).getSettings()) as SetupPriceSettings;
  } catch {
    return {};
  }
}

/** The checkbox's words: the service name exactly as set in Admin, and its price for this many items (no other words). */
export const setupLabel = (s: Pick<SetupService, "name" | "priceCents" | "additionalCents" | "outsideKjExtraCents">, items = 1, inKj = true, cents?: number) => `${s.name} ${money(cents ?? setupPriceFor(s, items, inKj))}`;

/**
 * Setup's price for an order's items (the pay page, the phone and the line put on the order): the usual first plus
 * additional price for its item count, or, with the Owner's per-category list (Payments decision Y19; blank = today),
 * each listed category's items at their own price and the other items by the usual rule.
 */
export async function setupCentsForOrder(svc: Pick<SetupService, "priceCents" | "additionalCents" | "outsideKjExtraCents">, orderId: number, countIds: number[] = [], inKj = true, exec: Pick<typeof db, "select"> = db, settings?: Record<string, unknown>): Promise<number> {
  const usual = (n: number) => setupPriceFor(svc, n, inKj);
  const st = settings ?? ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  if (String(st.setupPriceByCategory ?? "").trim()) {
    const rows = await exec
      .select({ qty: schema.orderItems.qty, cat: schema.categories.name })
      .from(schema.orderItems)
      .leftJoin(schema.products, eq(schema.products.id, schema.orderItems.productId))
      .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
      .where(inArray(schema.orderItems.orderId, [...new Set([orderId, ...countIds])]));
    const { setupByCategory } = await import("@/lib/y-options");
    const own = setupByCategory(rows.map((r) => ({ category: r.cat, qty: r.qty })), st, usual);
    if (own !== null) return own;
  }
  return usual(await orderItemCount(orderId, exec, countIds));
}

/**
 * Puts the Setup line on (wanted) or takes this page's unpaid Setup line off (not wanted), then brings the order's tax and
 * total in step. One Setup line at most; a line staff added in Admin is never touched. Returns whether the order changed.
 */
export async function applySetupChoice(orderId: number, wanted: boolean, from: SetupFrom = "pay_page", countIds: number[] = []): Promise<boolean> {
  // the order history and the line's note say where the customer chose it (it said "on the pay page" for a phone order)
  const where = from === "phone" ? "on the phone" : "on the pay page";
  const s = await setupService();
  const inKj = await setupInKj(await orderAddress(orderId)); // the delivery check runs before the transaction (it may ask the map service)
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>; // Y19, read before the transaction
  return db.transaction(async (tx) => {
    const ours = await tx
      .select()
      .from(schema.orderServices)
      .where(and(eq(schema.orderServices.orderId, orderId), inArray(schema.orderServices.note, SETUP_NOTES), isNull(schema.orderServices.lockedAt)));
    const { syncServiceTotals } = await import("@/lib/order-services");
    const history = (reason: string) => tx.insert(schema.orderStatusHistory).values({ orderId, fromStatus: null, toStatus: "PENDING_PAYMENT", userId: null, reason });
    if (!wanted || !s) {
      if (!ours.length) return false;
      for (const r of ours) await tx.delete(schema.orderServices).where(eq(schema.orderServices.id, r.id));
      await syncServiceTotals(tx, orderId);
      await tx.insert(schema.auditLog).values({ action: from === "phone" ? "order.setup_removed_by_phone" : "order.setup_removed_on_pay_page", entityType: "order", entityId: String(orderId), before: ours.map((r) => ({ name: r.name, amountCents: r.amountCents })) as never });
      await history(`Service removed: ${ours[0].name} ${money(ours[0].amountCents)} by the customer ${where}`);
      return true;
    }
    // the price for this order's items (first + each additional); already on at that price: nothing to do; a price
    // changed in Admin since: the line follows it
    const cents = await setupCentsForOrder(s, orderId, countIds, inKj, tx, st);
    const note = from === "phone" ? SETUP_NOTE_PHONE : SETUP_NOTE;
    if (ours.length === 1 && ours[0].name === s.name && ours[0].amountCents === cents && ours[0].taxable === s.taxable) return false;
    for (const r of ours) await tx.delete(schema.orderServices).where(eq(schema.orderServices.id, r.id));
    await tx.insert(schema.orderServices).values({ orderId, name: s.name, amountCents: cents, taxable: s.taxable, note, showNoteOnReceipt: false, createdBy: null });
    await syncServiceTotals(tx, orderId);
    await tx.insert(schema.auditLog).values({ action: from === "phone" ? "order.setup_added_by_phone" : "order.setup_added_on_pay_page", entityType: "order", entityId: String(orderId), after: { name: s.name, amountCents: cents, taxable: s.taxable } as never });
    await history(`Service added: ${s.name} ${money(cents)}${s.taxable ? " (taxable)" : ""} by the customer ${where}`);
    return true;
  });
}

/**
 * New booking's live total with Setup (Abraham, Dec 1, 2026): the quote plus the Setup price, and the sales tax it adds
 * when the service is taxable (one tax on rentals + delivery + Setup, as the saved order). No address priced yet: the
 * Setup line is shown and the total waits, as for delivery.
 */
export function quoteWithSetup<T extends { subtotalCents: number; deliveryCents: number | null; taxCents: number | null; taxPercent: number | null; totalCents: number | null }>(q: T, s: SetupService, items = 1, inKj = true): T & { setup: { name: string; cents: number } } {
  const price = setupPriceFor(s, items, inKj);
  const setup = { name: s.name, cents: price };
  if (q.totalCents === null || q.taxCents === null) return { ...q, setup };
  const base = q.subtotalCents + (q.deliveryCents ?? 0);
  const pct = String(q.taxPercent ?? 0);
  const addTax = s.taxable ? taxOn(base + price, pct) - taxOn(base, pct) : 0;
  return { ...q, setup, taxCents: q.taxCents + addTax, totalCents: q.totalCents + price + addTax };
}

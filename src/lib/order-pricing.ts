import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getSettings } from "@/lib/settings";

/**
 * Every payment link charges items + delivery + tax (Abraham, Nov 12, 2026). Phone orders are priced at checkout;
 * orders made in Admin (New booking) and older orders get priced here, from their delivery address, before a link
 * is made. Already-priced orders are left as they are. Returns false when the address isn't in the delivery area
 * (or there is none), so no link goes out for the items alone.
 */
/**
 * Delivery and sales tax on a rentals total (Nov 24, 2026: one place, used by saved orders and the booking screen's
 * live total, so the screen, the payment link, the text and the order page match to the cent). Null = no price.
 */
export async function totalsFor(subtotalCents: number, offerNote: string | null, address: string | null | undefined, eventDate: string, s: Awaited<ReturnType<typeof getSettings>>, lines: { productId: number; qty: number; day?: string | number }[] = [], who: { phone?: string | null; bookingRentalsCents?: number; untaxedCents?: number } = {}) {
  // the 4th Sunday does not change delivery (Abraham, Nov 27, 2026, 10:22 AM ET: "Should not be double"), unless the
  // Owner sets the Y3 / Y4 options (bookingDeliveryCents)
  // Where we deliver: the house's zone on the delivery map (outside every zone = no price, never guessed)
  const { deliveryQuote } = await import("@/lib/delivery-areas");
  const q = await deliveryQuote(address, s, undefined, eventDate);
  if (!q.ok) return null;
  // Delivery pricing (Abraham, Nov 27, 2026, 10:13-10:30 AM ET): one flat charge per booking, by its items and whether
  // the house is inside the Kiryas Joel line (src/lib/delivery-flat.ts)
  const { totalsWithFee } = await import("@/lib/pricing");
  const fee = await bookingDeliveryCents(lines, q, s, eventDate, { offerNote, phone: who.phone ?? null, rentalsCents: who.bookingRentalsCents ?? subtotalCents });
  return totalsWithFee(subtotalCents, q.zone, fee, s, address, who.untaxedCents ?? 0);
}

/**
 * A booking's delivery charge (shared by saved orders, New booking's live total and the phone's checkout). Today: the
 * flat charge (delivery-flat.ts). Payments decisions Y1, Y3 and Y4 (Owner options, each at today's value to start): the
 * map zone price instead, a customer's own price, the free 4th Sunday's free delivery or times, free delivery from an
 * amount. With every option at its start value the result is the flat charge exactly.
 */
export async function bookingDeliveryCents(lines: { productId: number; qty: number; day?: string | number }[], q: { kind?: "local" | "area" | "outside"; feeCents: number; fixed?: boolean }, s: Awaited<ReturnType<typeof getSettings>>, eventDate: string, o: { offerNote: string | null; phone: string | null; rentalsCents: number }): Promise<number> {
  // New plan WF-30 (deliveryRulesOn, Off = never): an Owner's ZIP or town rule is the whole charge, exactly as set
  if (q.fixed) return q.feeCents;
  const { yChoice, adjustDelivery } = await import("@/lib/y-options");
  const sx = s as unknown as Record<string, unknown>;
  const { bookingFlatDelivery } = await import("@/lib/delivery-flat");
  const base = yChoice("deliveryPriceBase", sx) === "map" ? q.feeCents : (await bookingFlatDelivery(lines, q.kind ?? "outside", s, eventDate)).cents;
  const { hasFourthSunday } = await import("@/lib/offers");
  const fee = adjustDelivery(base, { phone: o.phone, rentalsCents: o.rentalsCents, fourthSunday: hasFourthSunday(o.offerNote) }, sx);
  // Audit (Dec 3, 2026): WF-6-8 free delivery over an amount also with map zone prices, on the booking's real rentals
  const over = (await import("@/lib/order-thresholds")).freeDeliveryOver(sx);
  return over !== null && fee > 0 && o.rentalsCents >= over ? 0 : fee;
}

/** Why an address has no delivery price, in words for staff; null = it can be priced. */
export async function addressProblem(address: string | null | undefined, s: Awaited<ReturnType<typeof getSettings>>, eventDate?: string): Promise<string | null> {
  const { deliveryQuote, spellingHint } = await import("@/lib/delivery-areas");
  const q = await deliveryQuote(address, s, undefined, eventDate ?? new Date());
  if (q.ok) return null;
  if (q.reason === "outside") return "We don't deliver to this address: the house is outside every zone on the delivery price map.";
  if (q.reason === "no_address") return "Add the delivery address first (house number, street, town and ZIP).";
  if (q.reason === "no_price") return "This zone has no price yet. Ask the Owner to set it in Delivery settings.";
  const hint = address ? spellingHint(address, s.localStreets) : null;
  return `This address could not be found on the map. Check the spelling of the house number, street, town and ZIP${hint ? ` (did you mean ${hint}?)` : ""}, fix it on the order, and try again.`;
}

/**
 * Deep check Nov 30 5:58 PM D22: a booking of several days (one payment group) carries its one delivery charge on its
 * first day. When staff cancel that first day after every day was priced, the next day becomes the first and must
 * carry the charge; it had none and ensurePriced kept its old price, so its pay link charged no delivery. True when
 * this unpaid day is now the group's first live day, has no delivery charge, and a cancelled day of the group had one.
 */
/** Payments decision Y1: the Owner's "perDay" delivery choice (one charge per booking, "perOrder", is today). */
async function deliveryEveryDay(): Promise<boolean> {
  const { yChoice } = await import("@/lib/y-options");
  return yChoice("deliveryChargeDays", (await getSettings()) as unknown as Record<string, unknown>) === "perDay";
}

async function carriesMovedDelivery(o: typeof schema.orders.$inferSelect): Promise<boolean> {
  if (!o.paymentGroupId || o.paidCents > 0 || o.deliveryFeeCents > 0 || o.status === "CANCELLED") return false;
  if (await deliveryEveryDay()) return false; // Y1 perDay: every day carries its own charge
  const group = await db.select().from(schema.orders).where(eq(schema.orders.paymentGroupId, o.paymentGroupId));
  const live = group.filter((g) => g.status !== "CANCELLED").sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.id - b.id);
  if (live[0]?.id !== o.id) return false;
  return group.some((g) => g.status === "CANCELLED" && g.deliveryFeeCents > 0);
}

/**
 * Deep check Nov 30 9:00 PM E1: the other way round. A waiting, unpaid day of a booking that is NOT its first live
 * day must not carry the one delivery charge. It kept it when an earlier day came back to life (staff put a cancelled
 * day back, or "Check availability again" held a released day again), so the booking was charged delivery twice.
 */
async function carriesExtraDelivery(o: typeof schema.orders.$inferSelect): Promise<boolean> {
  if (!o.paymentGroupId || o.paidCents > 0 || o.deliveryFeeCents <= 0 || o.status !== "PENDING_PAYMENT") return false;
  if (await deliveryEveryDay()) return false; // Y1 perDay: the other days keep their own charge
  const group = await db.select().from(schema.orders).where(eq(schema.orders.paymentGroupId, o.paymentGroupId));
  const live = group.filter((g) => g.status !== "CANCELLED").sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.id - b.id);
  return live.length > 1 && live[0]?.id !== o.id;
}

/**
 * Deep check Nov 30 9:00 PM E1 / E2: after a day of a booking is cancelled or comes back, the booking's days still
 * waiting for payment with nothing paid are priced again together, in date order, so exactly the first live day
 * carries the one delivery charge (as chooseLinkOption and the D22 Admin cancel already do).
 */
export async function repriceGroupWaiting(orderIds: number[]): Promise<void> {
  if (!orderIds.length) return;
  const rows = await db.select({ g: schema.orders.paymentGroupId }).from(schema.orders).where(inArray(schema.orders.id, orderIds));
  const groups = [...new Set(rows.map((r) => r.g).filter((g): g is number => g != null))];
  for (const gid of groups) {
    const again = await db
      .update(schema.orders)
      .set({ totalCents: null })
      .where(and(eq(schema.orders.paymentGroupId, gid), eq(schema.orders.status, "PENDING_PAYMENT"), eq(schema.orders.paidCents, 0)))
      .returning({ id: schema.orders.id, d: schema.orders.eventDate });
    for (const r of again.sort((a, b) => a.d.localeCompare(b.d) || a.id - b.id)) await ensurePriced(r.id);
  }
}

/**
 * opts.keepDeliveryCents (open question Q3, editAddKeepDeliveryOn, Off = never passed): Edit Order only added items to
 * a paid booking, so the delivery charge it was paid with is kept (the Owner's own delivery price by hand still wins).
 */
export async function ensurePriced(orderId: number, opts: { keepDeliveryCents?: number | null } = {}): Promise<boolean> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return false;
  if (o.totalCents !== null && !(await carriesMovedDelivery(o)) && !(await carriesExtraDelivery(o))) return true;
  // Tax exempt (Abraham, Nov 26, 2026, 9:56 PM): a school or organization with an exempt certificate pays no sales tax
  // Payments decision Y20: the Owner's new rate from its date (blank = the rate as today)
  const s0 = (await import("@/lib/y-options")).withTaxOn(await getSettings(), o.eventDate);
  const s = o.taxExempt ? { ...s0, salesTaxPercent: "0", taxRatesByZone: "", salesTaxByCounty: "" } : s0; // item 51: no zone rate either (B-09: nor a county rate)
  // Offers first (the customer is on the order now): the rentals total after the one offer (Nov 17, 2026)
  const { refreshOrderTotals } = await import("@/lib/orders");
  await refreshOrderTotals(orderId);
  const [fresh] = await db.select({ subtotalCents: schema.orders.subtotalCents, offerNote: schema.orders.offerNote }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  // One delivery charge per booking (Abraham, Nov 27, 2026, 1:06 AM): a booking of several days (one payment group)
  // has it on its first day, counting every item of the booking; the other days have no delivery charge
  const group = o.paymentGroupId ? await db.select().from(schema.orders).where(eq(schema.orders.paymentGroupId, o.paymentGroupId)) : [o];
  const live = group.filter((g) => g.status !== "CANCELLED").sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.id - b.id);
  // Payments decision Y1 "perDay": every day carries its own delivery charge, for its own items ("perOrder" = today)
  const everyDay = await deliveryEveryDay();
  const first = everyDay || (live[0] ?? o).id === o.id;
  const groupLines = await db.select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty, day: schema.orderItems.orderId }).from(schema.orderItems).where(inArray(schema.orderItems.orderId, (everyDay || !live.length ? [o] : live).map((g) => g.id)));
  // Y1: a customer's own delivery price (by phone) and free delivery from an amount (the booking's rentals)
  const phone = o.customerId ? ((await db.select({ phone: schema.customers.phone }).from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1))[0]?.phone ?? null) : null;
  const others = everyDay ? 0 : live.filter((g) => g.id !== o.id).reduce((n, g) => n + g.subtotalCents, 0);
  // Books B4: the Owner's untaxed catalog items (blank list = 0, as today)
  const { orderUntaxedCents } = await import("@/lib/orders");
  const untaxed = await orderUntaxedCents(db, orderId, fresh.subtotalCents);
  const t0 = await totalsFor(fresh.subtotalCents, fresh.offerNote, o.deliveryAddress, o.eventDate, s, groupLines, { phone, bookingRentalsCents: fresh.subtotalCents + others, untaxedCents: untaxed });
  if (!t0) return false; // outside every zone, or not found: never guessed (pricingProblem says which)
  const { totalsWithFee } = await import("@/lib/pricing");
  // Payments decision Y2: the Owner's delivery price by hand on this order (switch off = never)
  const { deliveryOverrideFor } = await import("@/lib/delivery-override");
  // Main proof CR-B59 (deliveryMethodsOn, Off = null): customer pickup or staffed service charges its own fee
  const methodFee = first ? await (await import("@/lib/delivery-methods")).deliveryMethodCentsFor(orderId) : null;
  const hand = first ? ((await deliveryOverrideFor(orderId)) ?? methodFee ?? (opts.keepDeliveryCents ?? null)) : null;
  const t = hand !== null ? totalsWithFee(fresh.subtotalCents, t0.zone, hand, s, o.deliveryAddress, untaxed) : first ? t0 : totalsWithFee(fresh.subtotalCents, t0.zone, 0, s, o.deliveryAddress, untaxed);
  // Custom-amount services staff added (Nov 26, 2026) count in the total and the sales tax
  const { serviceSumsFor, withServices } = await import("@/lib/order-services");
  // order discounts (Dec 2, 2026): worked out again on the rentals and delivery as priced now
  await (await import("@/lib/order-discounts")).refreshDiscounts(db as never, orderId, { subtotalCents: t.subtotalCents, deliveryFeeCents: t.deliveryFeeCents });
  const w = withServices(t, await serviceSumsFor(orderId));
  await db
    .update(schema.orders)
    .set({ deliveryZone: w.zone, deliveryFeeCents: w.deliveryFeeCents, taxPercent: w.taxPercent, taxCents: w.taxCents, totalCents: w.totalCents, servicesCents: w.servicesCents, servicesTaxCents: w.servicesTaxCents, updatedAt: new Date() })
    .where(eq(schema.orders.id, orderId));
  // New plan CR-12 (switch pricingOrderSpec71, Off = nothing): the document's pricing order
  await (await import("@/lib/price-pipeline")).applyPricingOrderSpec71(db, orderId);
  // Books deep check B-25 (Dec 3, 2026): "Round Sales Tax Once per Booking" (Off to start)
  if (o.paymentGroupId) {
    const { booksOption } = await import("@/lib/books-options");
    if (booksOption(s0 as unknown as Record<string, unknown>, "taxRoundPerBooking") === "on") await roundGroupTaxOnce(o.paymentGroupId);
  }
  // New plan WF-37: a sales tax set by hand (taxOverrideOn) stays after the order is priced again
  await (await import("@/lib/tax-override")).reapplyTaxOverride(db, orderId);
  // Address check with two backups (Abraham, Nov 27, 2026): which service placed the house, or the "not confirmed" mark
  const { noteAddressCheck } = await import("@/lib/address-checks");
  await noteAddressCheck(orderId);
  return true;
}

/**
 * Books deep check B-25 (Dec 3, 2026): a booking of several days has its sales tax rounded once, on all its days
 * together; the cent left over goes on the first day (each day rounded on its own could be a cent or two off "rate x
 * the booking"). Only while no day is paid, every day has the same rate and no day has custom services; otherwise each
 * day keeps its own rounding (today). Running it again changes nothing.
 */
export async function roundGroupTaxOnce(groupId: number): Promise<boolean> {
  const days = (await db.select().from(schema.orders).where(eq(schema.orders.paymentGroupId, groupId)))
    .filter((d) => d.status !== "CANCELLED")
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.id - b.id);
  if (days.length < 2) return false;
  if (days.some((d) => d.totalCents === null || d.paidCents > 0 || d.servicesCents !== 0 || d.taxPercent == null || d.taxPercent !== days[0].taxPercent)) return false;
  // Books B4 / WF-34: with untaxed items in use each day keeps its own tax (as roundGroupTax)
  if ((await import("@/lib/tax-categories")).untaxedActive((await getSettings()) as unknown as Record<string, unknown>)) return false;
  const { taxOn } = await import("@/lib/pricing");
  const rate = days[0].taxPercent!;
  const own = days.map((d) => taxOn(d.subtotalCents + d.deliveryFeeCents, rate));
  const whole = taxOn(days.reduce((n, d) => n + d.subtotalCents + d.deliveryFeeCents, 0), rate);
  const firstTax = whole - own.slice(1).reduce((n, c) => n + c, 0);
  if (firstTax < 0) return false;
  const want = [firstTax, ...own.slice(1)];
  let changed = false;
  for (const [i, d] of days.entries()) {
    if (d.taxCents === want[i]) continue;
    await db.update(schema.orders).set({ taxCents: want[i], totalCents: d.subtotalCents + d.deliveryFeeCents + want[i], updatedAt: new Date() }).where(eq(schema.orders.id, d.id));
    changed = true;
  }
  // New plan WF-37: a day with its sales tax set by hand keeps it
  const { reapplyTaxOverride } = await import("@/lib/tax-override");
  for (const d of days) await reapplyTaxOverride(db, d.id);
  return changed;
}

/** Prices every order in a payment group (several rental days paid with one link). */
export async function ensureGroupPriced(orderIds: number[]): Promise<boolean> {
  let ok = true;
  for (const id of orderIds) ok = (await ensurePriced(id)) && ok;
  if (ok && orderIds.length > 1) await roundGroupTax(orderIds);
  return ok;
}

/**
 * Payments deep check Dec 2 item 12: with Admin taxRounding "perBooking", the unpaid days of a booking waiting for
 * payment get their sales tax rounded once for the booking (the last day takes the difference). Per day (the default,
 * today): nothing changes. A day already paid or not waiting is never touched; tax-exempt days stay at $0.
 */
async function roundGroupTax(orderIds: number[]) {
  const s = (await getSettings()) as Record<string, unknown>;
  const { roundTaxPerBooking, taxRoundingOf } = await import("@/lib/pricing");
  if (taxRoundingOf(s) !== "perBooking") return;
  if ((await import("@/lib/tax-categories")).untaxedActive(s)) return; // Books B4 / WF-34: with untaxed items, the tax stays per day
  const rows = (await db.select().from(schema.orders).where(inArray(schema.orders.id, orderIds)))
    .filter((o) => o.status === "PENDING_PAYMENT" && o.paidCents === 0 && o.totalCents !== null && o.taxPercent && !o.taxExempt)
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.id - b.id);
  if (rows.length < 2) return;
  // the days' tax as priced per day (services carry their own tax and stay as they are)
  const base = rows.map((o) => ({ id: o.id, subtotalCents: o.subtotalCents, deliveryFeeCents: o.deliveryFeeCents, taxPercent: o.taxPercent!, taxCents: o.taxCents - (o.servicesTaxCents ?? 0), totalCents: o.totalCents! }));
  const { taxOn } = await import("@/lib/pricing");
  const { taxedDelivery } = await import("@/lib/y-options");
  const perDay = base.map((d) => ({ ...d, taxCents: taxOn(d.subtotalCents + taxedDelivery(d.deliveryFeeCents, s), d.taxPercent) }));
  const done = roundTaxPerBooking(perDay, s);
  for (let i = 0; i < done.length; i++) {
    const diff = done[i].taxCents - base[i].taxCents;
    if (!diff) continue;
    await db.update(schema.orders).set({ taxCents: sql`${schema.orders.taxCents} + ${diff}`, totalCents: sql`${schema.orders.totalCents} + ${diff}`, updatedAt: new Date() }).where(and(eq(schema.orders.id, done[i].id), eq(schema.orders.paidCents, 0)));
  }
  // New plan WF-37: a day with its sales tax set by hand keeps it
  const { reapplyTaxOverride } = await import("@/lib/tax-override");
  for (const d of rows) await reapplyTaxOverride(db, d.id);
}


/** Why an order has no delivery price, in words for staff (Abraham, Nov 15, 2026). Null = it can be priced. */
export async function pricingProblem(orderId: number): Promise<string | null> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o || o.totalCents !== null) return null;
  const s = await getSettings();
  const { deliveryQuote, spellingHint } = await import("@/lib/delivery-areas");
  const q = await deliveryQuote(o.deliveryAddress, s);
  if (q.ok) return null;
  if (q.reason === "outside") return "We don't deliver to this address: the house is outside every zone on the delivery price map.";
  if (q.reason === "no_address") return "Add the delivery address first (house number, street, town and ZIP).";
  if (q.reason === "no_price") return "This zone has no price yet. Ask the Owner to set it in Delivery settings.";
  const hint = o.deliveryAddress ? spellingHint(o.deliveryAddress, s.localStreets) : null;
  return `This address could not be found on the map. Check the spelling of the house number, street, town and ZIP${hint ? ` (did you mean ${hint}?)` : ""}, fix it on the order, and try again.`;
}

/** The booking screen's live total (Nov 24, 2026): exactly what the booking will cost once saved. */
export type BookingQuote = {
  itemsCents: number;
  offerCents: number;
  offerNote: string | null;
  subtotalCents: number;
  deliveryCents: number | null;
  taxCents: number | null;
  taxPercent: number | null;
  totalCents: number | null;
  /** Why there is no delivery price (then no payment link is sent) */
  problem: string | null;
  /** "Your free fourth Sunday was applied. Only one discount ..." when a discount was left out (null = none) */
  oneDiscount?: string | null;
  /** New plan WF-4.4-7: the priced item lines (laser sets one by one, paddle boats split by price), for a saved quote */
  lines?: { productId: number; name: string; category: string; qty: number; unitPriceCents: number }[];
};

/**
 * Prices a booking before it is saved, with the same steps a saved order goes through (createOrderWithItems, then
 * refreshOrderTotals and ensurePriced): item prices, the laser add-on price, the one best offer (customer discount
 * by phone included), then delivery and sales tax. Nothing is written.
 */
export async function quoteBooking(input: { items: { productId: number; qty: number }[]; eventDate: string; thuSun: boolean; phone: string | null; address: string | null; taxExempt?: boolean }): Promise<BookingQuote> {
  // Tax exempt (Abraham, Nov 26, 2026, 9:56 PM): the live total has no sales tax, the same as the saved order
  const s0 = (await import("@/lib/y-options")).withTaxOn(await getSettings(), input.eventDate); // Y20: the rate on that date
  const s = input.taxExempt ? { ...s0, salesTaxPercent: "0", taxRatesByZone: "" } : s0; // item 51: no zone rate either
  const { inArray, sql } = await import("drizzle-orm");
  const items = input.items.filter((i) => i.qty > 0).sort((a, b) => a.productId - b.productId); // the saved order's line order
  const ids = items.map((i) => i.productId);
  const prods = ids.length
    ? await db
        .select({ id: schema.products.id, name: schema.products.name, priceCents: schema.products.priceCents, categoryId: schema.products.categoryId, cat: sql<string>`COALESCE(${schema.categories.name}, '')`, details: schema.products.details })
        .from(schema.products)
        .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
        .where(inArray(schema.products.id, ids))
    : [];
  const byId = new Map(prods.map((p) => [p.id, p]));
  const { laserAddonPrices, laserPackHolidayHalf, paddleTableFor } = await import("@/lib/orders");
  const known = items.filter((i) => byId.has(i.productId));
  // Laser sets are one line each on the saved order (every third set half price), so they are priced one by one here too
  const isLaser = (id: number) => /laser/i.test(byId.get(id)!.cat);
  const units = known.flatMap((i) => (isLaser(i.productId) ? Array.from({ length: i.qty }, () => ({ productId: i.productId, qty: 1 })) : [i]));
  const laser = await laserAddonPrices(db, units.map((i, n) => ({ key: n + 1, name: byId.get(i.productId)!.name, cat: byId.get(i.productId)!.cat, priceCents: byId.get(i.productId)!.priceCents, productId: i.productId })), await laserPackHolidayHalf(db, input.eventDate));
  const priced = units.map((i, n) => ({ id: n + 1, productId: i.productId, qty: i.qty, unitPriceCents: laser.get(n + 1) ?? byId.get(i.productId)!.priceCents, category: byId.get(i.productId)!.cat, categoryId: byId.get(i.productId)!.categoryId ?? null }));
  // Q29 (Abraham, Dec 2, 2026): paddle boats at the first price, then the later price from the Admin boat number on,
  // as the saved order's lines (orders.ts repricePaddleBoats)
  const { isPaddleCat, paddleSplit, paddleTierRule } = await import("@/lib/orders");
  const paddles = priced.filter((l) => isPaddleCat(l.category));
  const rule = paddles.length ? await paddleTierRule(db) : null;
  const split = rule ? paddleSplit(paddles, rule) : new Map<number, { first: number; later: number }>();
  // Payments decision Y10: the Owner's paddle boat price table, as the saved order's lines (blank = the two prices)
  const table = paddles.length ? await paddleTableFor(db, input.eventDate) : null;
  const { paddleTableSplit } = await import("@/lib/y-options");
  const tsplit = table ? paddleTableSplit(paddles, table, (pid) => byId.get(pid)!.priceCents) : null;
  const todayLines = priced.flatMap((l) => {
    if (tsplit && isPaddleCat(l.category)) {
      const want = tsplit.get(l.productId);
      if (!want) return [];
      tsplit.delete(l.productId);
      return want.map((w, k) => ({ ...l, id: l.id + k * 10_000, qty: w.qty, unitPriceCents: w.cents }));
    }
    const t = split.get(l.productId);
    if (!rule || !t || !isPaddleCat(l.category)) return [l];
    split.delete(l.productId); // one pair of lines per boat item
    return [
      { ...l, qty: t.first, unitPriceCents: rule.first ?? byId.get(l.productId)!.priceCents },
      { ...l, id: l.id + 10_000, qty: t.later, unitPriceCents: rule.later },
    ].filter((x) => x.qty > 0);
  });
  // Main plan row 24 (WF-28 / WF-29): the same day and season prices and customer price lists a saved order gets
  // (orders.ts recalcSubtotal). Both switches Off (default): the lines above, untouched (src/lib/rule-types/line-prices.ts)
  const lines = await (await import("@/lib/rule-types/line-prices")).quoteLineRules(todayLines, (pid) => byId.get(pid)!.name, { eventDate: input.eventDate, phone: input.phone, address: input.address }, s as unknown as Record<string, unknown>);
  const itemsCents = lines.reduce((t, l) => t + l.qty * l.unitPriceCents, 0);
  const { addDays, todayISO } = await import("@/lib/dates");
  const { pickupDateFor } = await import("@/lib/availability");
  const pickupDate = input.thuSun ? addDays(input.eventDate, 4) : pickupDateFor(input.eventDate, s);
  const customerId = input.phone ? ((await db.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.phone, input.phone)).limit(1))[0]?.id ?? null) : null;
  const { offerChoice, offerSwitches } = await import("@/lib/offers");
  const { discountForPhone } = await import("@/lib/customer-discounts");
  const offer = lines.length
    ? await offerChoice(db, { id: 0, customerId, eventDate: input.eventDate, pickupDate, spanDays: 0 }, lines, await offerSwitches(db), () => discountForPhone(db as never, input.phone, todayISO()))
    : { discountCents: 0, note: null, applied: [], leftOut: [] };
  const subtotalCents = itemsCents - offer.discountCents;
  const { untaxedCents } = await import("@/lib/y-options");
  const { itemTaxCategory } = await import("@/lib/tax-categories");
  const untaxed = untaxedCents(lines.map((l) => ({ productId: l.productId, name: byId.get(l.productId)!.name, qty: l.qty, unitPriceCents: l.unitPriceCents, taxCategory: itemTaxCategory(byId.get(l.productId)!.details) })), s as unknown as Record<string, unknown>, subtotalCents); // Books B4, WF-34
  const t0 = lines.length ? await totalsFor(subtotalCents, offer.note, input.address, input.eventDate, s, known, { phone: input.phone, untaxedCents: untaxed }) : null;
  // New plan CR-12 (switch pricingOrderSpec71, Off = today's totals as they are): the document's pricing order. A quote
  // has no services or staff discounts yet, so its tax and total come out the same; the steps are the document's.
  const pipe = await import("@/lib/price-pipeline");
  let t = t0;
  if (t0 && (await pipe.pricingOrderSpec71On(db))) {
    const { taxedDelivery } = await import("@/lib/y-options");
    const r = pipe.priceSpec71({ lines: lines.map((l) => ({ label: byId.get(l.productId)!.name, qty: l.qty, unitCents: l.unitPriceCents })), offerCents: offer.discountCents, offerNote: offer.note, handPriceCents: null, services: [], deliveryCents: t0.deliveryFeeCents, deliveryTaxed: taxedDelivery(1, s as unknown as Record<string, unknown>) === 1, discounts: [], untaxedCents: untaxed, taxPercent: t0.taxPercent });
    t = { ...t0, taxCents: r.taxCents, totalCents: r.totalCents };
  }
  return {
    lines: lines.map((l) => ({ productId: l.productId, name: byId.get(l.productId)!.name, category: l.category, qty: l.qty, unitPriceCents: l.unitPriceCents })),
    itemsCents,
    offerCents: offer.discountCents,
    offerNote: offer.note,
    subtotalCents,
    deliveryCents: t?.deliveryFeeCents ?? null,
    taxCents: t?.taxCents ?? null,
    taxPercent: t?.taxPercent != null ? Number(t.taxPercent) : null,
    totalCents: t?.totalCents ?? null,
    problem: t || !lines.length ? null : await addressProblem(input.address, s, input.eventDate),
    oneDiscount: await (async () => {
      // One discount per order (Abraham, Dec 2, 2026, 12:04 AM, his approved words): only when a discount was left out
      const { oneDiscountKind, oneDiscountText } = await import("@/lib/discount-combine");
      const kind = oneDiscountKind(offer.applied, offer.leftOut);
      return kind && t?.totalCents != null ? oneDiscountText(kind, t.totalCents) : null;
    })(),
  };
}

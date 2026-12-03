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
export async function totalsFor(subtotalCents: number, offerNote: string | null, address: string | null | undefined, eventDate: string, s: Awaited<ReturnType<typeof getSettings>>, lines: { productId: number; qty: number; day?: string | number }[] = []) {
  void offerNote; // the 4th Sunday no longer changes delivery (Abraham, Nov 27, 2026, 10:22 AM ET: "Should not be double")
  // Where we deliver: the house's zone on the delivery map (outside every zone = no price, never guessed)
  const { deliveryQuote } = await import("@/lib/delivery-areas");
  const q = await deliveryQuote(address, s, undefined, eventDate);
  if (!q.ok) return null;
  // Delivery pricing (Abraham, Nov 27, 2026, 10:13-10:30 AM ET): one flat charge per booking, by its items and whether
  // the house is inside the Kiryas Joel line (src/lib/delivery-flat.ts)
  const { bookingFlatDelivery } = await import("@/lib/delivery-flat");
  const { totalsWithFee } = await import("@/lib/pricing");
  const fee = await bookingFlatDelivery(lines, q.kind ?? "outside", s, eventDate);
  return totalsWithFee(subtotalCents, q.zone, fee.cents, s, address);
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
async function carriesMovedDelivery(o: typeof schema.orders.$inferSelect): Promise<boolean> {
  if (!o.paymentGroupId || o.paidCents > 0 || o.deliveryFeeCents > 0 || o.status === "CANCELLED") return false;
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

export async function ensurePriced(orderId: number): Promise<boolean> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return false;
  if (o.totalCents !== null && !(await carriesMovedDelivery(o)) && !(await carriesExtraDelivery(o))) return true;
  // Tax exempt (Abraham, Nov 26, 2026, 9:56 PM): a school or organization with an exempt certificate pays no sales tax
  const s0 = await getSettings();
  const s = o.taxExempt ? { ...s0, salesTaxPercent: "0", taxRatesByZone: "", salesTaxByCounty: "" } : s0; // item 51: no zone rate either (B-09: nor a county rate)
  // Offers first (the customer is on the order now): the rentals total after the one offer (Nov 17, 2026)
  const { refreshOrderTotals } = await import("@/lib/orders");
  await refreshOrderTotals(orderId);
  const [fresh] = await db.select({ subtotalCents: schema.orders.subtotalCents, offerNote: schema.orders.offerNote }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  // One delivery charge per booking (Abraham, Nov 27, 2026, 1:06 AM): a booking of several days (one payment group)
  // has it on its first day, counting every item of the booking; the other days have no delivery charge
  const group = o.paymentGroupId ? await db.select().from(schema.orders).where(eq(schema.orders.paymentGroupId, o.paymentGroupId)) : [o];
  const live = group.filter((g) => g.status !== "CANCELLED").sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.id - b.id);
  const first = (live[0] ?? o).id === o.id;
  const groupLines = await db.select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty, day: schema.orderItems.orderId }).from(schema.orderItems).where(inArray(schema.orderItems.orderId, (live.length ? live : [o]).map((g) => g.id)));
  const t0 = await totalsFor(fresh.subtotalCents, fresh.offerNote, o.deliveryAddress, o.eventDate, s, groupLines);
  if (!t0) return false; // outside every zone, or not found: never guessed (pricingProblem says which)
  const { totalsWithFee } = await import("@/lib/pricing");
  const t = first ? t0 : totalsWithFee(fresh.subtotalCents, t0.zone, 0, s, o.deliveryAddress);
  // Custom-amount services staff added (Nov 26, 2026) count in the total and the sales tax
  const { serviceSumsFor, withServices } = await import("@/lib/order-services");
  // order discounts (Dec 2, 2026): worked out again on the rentals and delivery as priced now
  await (await import("@/lib/order-discounts")).refreshDiscounts(db as never, orderId, { subtotalCents: t.subtotalCents, deliveryFeeCents: t.deliveryFeeCents });
  const w = withServices(t, await serviceSumsFor(orderId));
  await db
    .update(schema.orders)
    .set({ deliveryZone: w.zone, deliveryFeeCents: w.deliveryFeeCents, taxPercent: w.taxPercent, taxCents: w.taxCents, totalCents: w.totalCents, servicesCents: w.servicesCents, servicesTaxCents: w.servicesTaxCents, updatedAt: new Date() })
    .where(eq(schema.orders.id, orderId));
  // Books deep check B-25 (Dec 3, 2026): "Round Sales Tax Once per Booking" (Off to start)
  if (o.paymentGroupId) {
    const { booksOption } = await import("@/lib/books-options");
    if (booksOption(s0 as unknown as Record<string, unknown>, "taxRoundPerBooking") === "on") await roundGroupTaxOnce(o.paymentGroupId);
  }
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
  const rows = (await db.select().from(schema.orders).where(inArray(schema.orders.id, orderIds)))
    .filter((o) => o.status === "PENDING_PAYMENT" && o.paidCents === 0 && o.totalCents !== null && o.taxPercent && !o.taxExempt)
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.id - b.id);
  if (rows.length < 2) return;
  // the days' tax as priced per day (services carry their own tax and stay as they are)
  const base = rows.map((o) => ({ id: o.id, subtotalCents: o.subtotalCents, deliveryFeeCents: o.deliveryFeeCents, taxPercent: o.taxPercent!, taxCents: o.taxCents - (o.servicesTaxCents ?? 0), totalCents: o.totalCents! }));
  const { taxOn } = await import("@/lib/pricing");
  const perDay = base.map((d) => ({ ...d, taxCents: taxOn(d.subtotalCents + d.deliveryFeeCents, d.taxPercent) }));
  const done = roundTaxPerBooking(perDay);
  for (let i = 0; i < done.length; i++) {
    const diff = done[i].taxCents - base[i].taxCents;
    if (!diff) continue;
    await db.update(schema.orders).set({ taxCents: sql`${schema.orders.taxCents} + ${diff}`, totalCents: sql`${schema.orders.totalCents} + ${diff}`, updatedAt: new Date() }).where(and(eq(schema.orders.id, done[i].id), eq(schema.orders.paidCents, 0)));
  }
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
  const s0 = await getSettings();
  const s = input.taxExempt ? { ...s0, salesTaxPercent: "0", taxRatesByZone: "" } : s0; // item 51: no zone rate either
  const { inArray, sql } = await import("drizzle-orm");
  const items = input.items.filter((i) => i.qty > 0).sort((a, b) => a.productId - b.productId); // the saved order's line order
  const ids = items.map((i) => i.productId);
  const prods = ids.length
    ? await db
        .select({ id: schema.products.id, name: schema.products.name, priceCents: schema.products.priceCents, categoryId: schema.products.categoryId, cat: sql<string>`COALESCE(${schema.categories.name}, '')` })
        .from(schema.products)
        .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
        .where(inArray(schema.products.id, ids))
    : [];
  const byId = new Map(prods.map((p) => [p.id, p]));
  const { laserAddonPrices } = await import("@/lib/orders");
  const known = items.filter((i) => byId.has(i.productId));
  // Laser sets are one line each on the saved order (every third set half price), so they are priced one by one here too
  const isLaser = (id: number) => /laser/i.test(byId.get(id)!.cat);
  const units = known.flatMap((i) => (isLaser(i.productId) ? Array.from({ length: i.qty }, () => ({ productId: i.productId, qty: 1 })) : [i]));
  const laser = await laserAddonPrices(db, units.map((i, n) => ({ key: n + 1, name: byId.get(i.productId)!.name, cat: byId.get(i.productId)!.cat, priceCents: byId.get(i.productId)!.priceCents, productId: i.productId })));
  const priced = units.map((i, n) => ({ id: n + 1, productId: i.productId, qty: i.qty, unitPriceCents: laser.get(n + 1) ?? byId.get(i.productId)!.priceCents, category: byId.get(i.productId)!.cat, categoryId: byId.get(i.productId)!.categoryId ?? null }));
  // Q29 (Abraham, Dec 2, 2026): paddle boats at the first price, then the later price from the Admin boat number on,
  // as the saved order's lines (orders.ts repricePaddleBoats)
  const { isPaddleCat, paddleSplit, paddleTierRule } = await import("@/lib/orders");
  const paddles = priced.filter((l) => isPaddleCat(l.category));
  const rule = paddles.length ? await paddleTierRule(db) : null;
  const split = rule ? paddleSplit(paddles, rule) : new Map<number, { first: number; later: number }>();
  const lines = priced.flatMap((l) => {
    const t = split.get(l.productId);
    if (!rule || !t || !isPaddleCat(l.category)) return [l];
    split.delete(l.productId); // one pair of lines per boat item
    return [
      { ...l, qty: t.first, unitPriceCents: rule.first ?? byId.get(l.productId)!.priceCents },
      { ...l, id: l.id + 10_000, qty: t.later, unitPriceCents: rule.later },
    ].filter((x) => x.qty > 0);
  });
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
  const t = lines.length ? await totalsFor(subtotalCents, offer.note, input.address, input.eventDate, s, known) : null;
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

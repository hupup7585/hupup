import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { formatMoney } from "@/lib/money";

/**
 * New plan WF-36 (Website-First p7 §6, plan item 18): "Why This Price". Staff open an order and see each step of its
 * price with its rule and amount: every line, the offer or price by hand, delivery with its zone, services and
 * discounts, sales tax with its percent and rounding, then total, paid and balance.
 *
 * Read only: it reports the numbers stored on the order and never prices it again or writes anything. When the stored
 * total is not the sum of the steps, a last "Difference" step shows the gap, so a mismatch is seen, never hidden.
 * Behind the Admin switch priceTraceOn (Off to start); never shown to a Delivery login (priceTraceVisible).
 */
export type PriceStepKind = "charge" | "summary" | "difference";
export type PriceStep = { step: string; rule: string; amountCents: number; runningCents: number; kind: PriceStepKind };

/** The switch (Admin > All Settings, Bookings). Off = the section is not on the order page. */
export function priceTraceOn(st: Record<string, unknown> | null | undefined): boolean {
  return st?.priceTraceOn === true || st?.priceTraceOn === "true";
}

/** The order page's own price check: a Delivery login never sees prices (it is also sent away by requireAdmin). */
export function rolesSeePrices(role: string | null | undefined): boolean {
  return Boolean(role) && role !== "delivery";
}

/** Whether the "Why This Price" section is shown: the switch is on and the role may see prices. */
export function priceTraceVisible(role: string | null | undefined, st: Record<string, unknown> | null | undefined): boolean {
  return priceTraceOn(st) && rolesSeePrices(role);
}

const m = (c: number) => formatMoney(c, { cents: true });

/** The ordered steps of an order's stored price; null = no such order. */
export async function priceTrace(orderId: number): Promise<PriceStep[] | null> {
  const { getOrderWithItems, pricesFrozen, orderUntaxedCents } = await import("@/lib/services/orders");
  const full = await getOrderWithItems(orderId);
  if (!full) return null;
  const { order: o, items, services } = full;
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  const { itemDisplayName } = await import("@/lib/item-name");
  const steps: PriceStep[] = [];
  let running = 0;
  const add = (step: string, rule: string, amountCents: number) => {
    running += amountCents;
    steps.push({ step, rule, amountCents, runningCents: running, kind: "charge" });
  };

  // 1. Each line: quantity × the unit price stored on the line (the catalog price, a laser set or paddle boat rule, or a price kept when confirmed)
  const frozen = await pricesFrozen(db, o.id);
  const catalog = new Map<number, number>();
  for (const i of items) {
    if (catalog.has(i.productId)) continue;
    const [p] = await db.select({ c: schema.products.priceCents }).from(schema.products).where(eq(schema.products.id, i.productId)).limit(1);
    catalog.set(i.productId, p?.c ?? 0);
  }
  for (const i of items) {
    const cat = catalog.get(i.productId) ?? 0;
    const lineCents = i.qty * i.unitPriceCents;
    const why =
      i.unitPriceCents === cat
        ? frozen ? "catalog price, frozen since the order was confirmed or paid" : "catalog price"
        : frozen
          ? `frozen price: kept on the line since the order was confirmed or paid (catalog price now ${m(cat)})`
          : `set price: a laser set, paddle boat or price rule (catalog price ${m(cat)})`;
    // WF-27 (priceRuleVersionsOn): the rule and version that priced the line, when it was recorded
    const { ruleLabel } = await import("@/lib/price-rules");
    const by = ruleLabel((i as { priceRule?: { name: string; version: number } | null }).priceRule);
    add(`Line: ${itemDisplayName(i.categoryName, i.name)}`, `${i.qty} × ${m(i.unitPriceCents)} = ${m(lineCents)}, ${why}${by ? `; priced by rule ${by}` : ""}`, lineCents);
  }
  const linesCents = running;

  // 2. Price by hand (the Owner's rentals amount, no offer on top) or the one offer / extra day
  if (o.handPriceCents !== null) {
    add("Price by Hand", `The rentals amount was set by hand to ${m(o.handPriceCents)}${o.handPriceReason ? ` (reason: ${o.handPriceReason})` : ""}${o.handPriceBy ? `, by ${o.handPriceBy}` : ""}; no offer applies on top.`, o.handPriceCents - linesCents);
  } else if (o.offerDiscountCents !== 0 || o.offerNote) {
    const d = o.offerDiscountCents;
    add(d < 0 ? "Extra Day" : "Offer", `${o.offerNote ?? "Offer"}: ${d < 0 ? `${m(-d)} added` : `${m(d)} off`} the rentals.`, -d);
  }
  const rentalsTraced = running;
  if (rentalsTraced !== o.subtotalCents) {
    // reported, not fixed: the rentals stored on the order are not the lines and the offer (shown again in Difference)
    steps.push({ step: "Rentals Stored", rule: `The order's stored rentals amount is ${m(o.subtotalCents)}, not ${m(rentalsTraced)} from the lines above.`, amountCents: 0, runningCents: running, kind: "summary" });
  }

  // 3. Delivery, with its zone
  {
    const { deliveryOverrideEntry } = await import("@/lib/delivery-override");
    const hand = await deliveryOverrideEntry(o.id).catch(() => null);
    const zone = o.deliveryZone ? `zone ${o.deliveryZone}` : "no zone stored";
    let rule: string;
    if (o.totalCents === null) rule = "Not priced yet: delivery is added when the order is priced.";
    else if (hand && hand.cents === o.deliveryFeeCents) rule = `Set by hand (${zone})${hand.reason ? `, reason: ${hand.reason}` : ""}.`;
    else if (o.deliveryFeeCents === 0 && o.paymentGroupId) rule = `No delivery charge on this day (${zone}): a booking of several days pays its one delivery charge on its first day.`;
    else rule = `Delivery charge for ${zone}${o.offerNote ? ` (offer on the order: ${o.offerNote})` : ""}.`;
    add("Delivery", rule, o.deliveryFeeCents);
  }

  // 4. Services and discounts staff added (a discount is a negative line)
  const { discountSpecs, discountLabel } = await import("@/lib/order-discounts");
  const specs = services.some((s) => s.amountCents < 0) ? await discountSpecs(o.id) : new Map();
  let n = 0;
  for (const s of services) {
    if (s.amountCents < 0) {
      const spec = specs.get(s.id);
      add("Discount", `${spec ? discountLabel(spec, -s.amountCents) : m(-s.amountCents)} off${spec?.afterDelivery ? " (after delivery)" : ""}${s.note ? `, reason: ${s.note}` : ""}${s.lockedAt ? "; paid, so it keeps its amount" : ""}.`, s.amountCents);
    } else {
      n++;
      add(`Service ${n}: ${s.name}`, `${m(s.amountCents)}, ${s.taxable ? "taxable" : "not taxed"}${s.lockedAt ? "; paid, so it keeps its amount" : ""}.`, s.amountCents);
    }
  }

  // 5. Sales tax: the stored amount, with the percent, what it was worked out on and the rounding
  {
    const { taxOn, taxRoundingOf } = await import("@/lib/pricing");
    const { taxedDelivery } = await import("@/lib/y-options");
    const { sumServices } = await import("@/lib/order-services");
    const { booksOption } = await import("@/lib/books-options");
    const pct = o.taxPercent;
    const rounding = booksOption(st, "taxRoundPerBooking") === "on" ? "rounded once per booking (the first day takes the cent)" : taxRoundingOf(st) === "perBooking" ? "rounded once per booking (the last day takes the difference)" : "rounded per day";
    let rule: string;
    if (o.totalCents === null || pct === null) rule = "Not priced yet: sales tax is added when the order is priced.";
    else if (o.taxExempt) {
      // Main proof 3 (taxExemptReasonsOn, Off = no reason shown): resale, exempt organization, ...
      const ER = await import("@/lib/tax-exempt-reasons");
      const why = ER.taxExemptReasonsOn(st) ? await ER.exemptReasonOf(o.id) : null;
      rule = `Tax exempt${o.exemptNumber ? ` (${o.exemptNumber})` : ""}${why ? `, ${why}` : ""}: no sales tax (${pct}%).`;
    }
    else {
      const untaxed = await orderUntaxedCents(db, o.id, o.subtotalCents);
      const fee = taxedDelivery(o.deliveryFeeCents, st);
      const sums = sumServices(services);
      const base = o.subtotalCents - untaxed + fee;
      const expected = taxOn(base, pct) + (sums.taxableCents ? taxOn(Math.max(0, o.subtotalCents + o.deliveryFeeCents + sums.taxableCents), pct) - taxOn(o.subtotalCents + o.deliveryFeeCents, pct) : 0);
      const on = Math.max(0, base + sums.taxableCents);
      rule = `${pct}% on ${m(on)} (rentals${untaxed ? ` less ${m(untaxed)} untaxed items` : ""}${fee ? " + delivery" : o.deliveryFeeCents ? ", delivery not taxed" : ""}${sums.taxableCents ? " + taxable services and discounts" : ""}), ${rounding}.`;
      if (expected !== o.taxCents) rule += ` The stored tax is ${m(o.taxCents - expected)} away from ${m(expected)} (the rate on that amount today): rounded with the booking's other days, or priced under an earlier setting.`;
    }
    add("Sales Tax", rule, o.taxCents);
    // Main proof 3 (taxPerLineOn, Off = not shown): which lines are taxed and each one's part of the sales tax
    const TL = await import("@/lib/tax-lines");
    if (TL.taxPerLineOn(st) && o.totalCents !== null && !o.taxExempt) {
      const { untaxedCents } = await import("@/lib/y-options");
      const lines: import("@/lib/tax-lines").TaxLine[] = [];
      for (const i of items) {
        const [p] = await db.select({ name: schema.products.name, d: schema.products.details }).from(schema.products).where(eq(schema.products.id, i.productId)).limit(1);
        const cents = i.qty * i.unitPriceCents;
        const un = untaxedCents([{ productId: i.productId, name: p?.name ?? "", qty: i.qty, unitPriceCents: i.unitPriceCents, taxCategory: ((p?.d ?? {}) as Record<string, unknown>)._taxCategory as string | null ?? null }], st as never, cents);
        lines.push({ label: p?.name ?? `Item ${i.productId}`, cents, taxed: un < cents });
      }
      if (o.deliveryFeeCents) lines.push({ label: "Delivery", cents: o.deliveryFeeCents, taxed: taxedDelivery(o.deliveryFeeCents, st) > 0 });
      for (const sv of services) lines.push({ label: sv.name, cents: sv.amountCents, taxed: sv.taxable });
      for (const l of TL.taxPerLine(lines, o.taxCents)) steps.push({ step: `Tax on ${l.label}`, rule: l.taxed ? "Taxed: its part of the sales tax above." : "Not taxed.", amountCents: l.taxCents, runningCents: running, kind: "summary" });
    }
  }

  // 6. Total, paid and balance (as stored), then any difference
  const chargesCents = running;
  const stored = o.totalCents;
  const total = stored ?? o.subtotalCents + o.servicesCents;
  steps.push({ step: "Total", rule: stored === null ? "Not priced yet: rentals and services only; delivery and sales tax come when it is priced." : "The total stored on the order (what the payment link charges).", amountCents: total, runningCents: total, kind: "summary" });
  let r = total;
  if (o.paidCents) {
    r -= o.paidCents;
    steps.push({ step: "Paid", rule: "Payments recorded on the order.", amountCents: -o.paidCents, runningCents: r, kind: "summary" });
  }
  if (o.refundDueAgainCents) {
    r += o.refundDueAgainCents;
    steps.push({ step: "Refund Added Back", rule: "A refund staff added back to the balance due.", amountCents: o.refundDueAgainCents, runningCents: r, kind: "summary" });
  }
  const { balanceDueCents } = await import("@/lib/balance-due");
  const bal = balanceDueCents(o);
  steps.push({ step: "Balance", rule: bal < 0 ? "Paid more than the total (credit owed)." : bal === 0 ? "Nothing left to pay." : "Still to pay.", amountCents: bal, runningCents: bal, kind: "summary" });
  if (total !== chargesCents) {
    steps.push({ step: "Difference", rule: `The stored total ${m(total)} is not the sum of the steps above (${m(chargesCents)}). Nothing was changed; check this order.`, amountCents: total - chargesCents, runningCents: total, kind: "difference" });
  }
  return steps;
}

import { sql } from "drizzle-orm";
import { taxOn } from "@/lib/pricing";

/**
 * New plan CR-12 (Complete Rental p9 §7.1, plan item 15, Dec 3, 2026): one pricing pipeline, in the document's order.
 *
 *   1. Items: each line, quantity × its unit price (the catalog price after the laser set and paddle boat rules).
 *   2. Override and rules: a price by hand replaces the rentals; an offer that adds to the rentals (Thursday to Sunday,
 *      a closed day, a second day) is a duration rule and comes here.
 *   3. Services: the services staff added.
 *   4. Delivery.
 *   5. Fees: the automatic added fees (stored as services today; the step is kept for when they are their own lines).
 *   6. Discounts and offers: the one offer that takes money off (worked out on the rentals it covers, as decided), then
 *      each discount staff added, in the order added. A discount on the whole order counts everything above it
 *      (rentals, services, delivery and fees). Never below $0.
 *   7. Sales tax: once, on the taxable amount (taxable rentals, taxable services and fees, delivery unless delivery is
 *      untaxed, less the discounts), rounded once.
 *   8. Deposit (only while deposits are active), then paid and balance.
 *
 * Switch pricingOrderSpec71 (Admin > All Settings, Payments), Off to start: Off = today's steps run unchanged (priceToday
 * below is a copy of today's arithmetic, used only to compare). On = after today's code prices an order, its tax and
 * total are set from priceSpec71 (applyPricingOrderSpec71), on every channel (phone checkout, website, New Booking,
 * Edit Order, services and discounts, the Tax Exempt box). A tax set by hand (WF-37) still wins afterwards.
 *
 * Never charges, refunds or voids anything: only an order's stored discount lines, tax and total.
 */

export type PipeLine = { label: string; qty: number; unitCents: number };
export type PipeCharge = { name: string; cents: number; taxable: boolean };
export type PipeDiscount = {
  label?: string;
  type: "amount" | "percent";
  amountCents?: number;
  percent?: number;
  /** a discount on one line: that line's amount (null = on the whole order) */
  lineBaseCents?: number | null;
  /** today only: a whole-order discount counts the delivery too */
  afterDelivery: boolean;
  /** paid: it keeps this amount */
  lockedCents?: number | null;
  /** no saved spec (an older discount): it keeps this amount */
  fixedCents?: number | null;
  taxable?: boolean;
};
export type PipeInput = {
  lines: PipeLine[];
  /** > 0 = money off the rentals (an offer); < 0 = added to the rentals (Thursday to Sunday, a closed day) */
  offerCents: number;
  offerNote?: string | null;
  handPriceCents: number | null;
  services: PipeCharge[];
  deliveryCents: number;
  deliveryTaxed: boolean;
  fees?: PipeCharge[];
  discounts: PipeDiscount[];
  /** rentals not taxed (Books B4), already capped at the rentals as today */
  untaxedCents: number;
  taxPercent: string;
  /** deposit rule while deposits are active, else null */
  deposit?: { kind: "percent" | "amount"; value: number } | null;
  paidCents?: number;
  refundDueAgainCents?: number;
};
export type PipeStepName = "items" | "override" | "services" | "delivery" | "fees" | "offer" | "discount" | "tax" | "total" | "deposit" | "paid" | "balance";
export type PipeStep = { step: PipeStepName; label: string; amountCents: number; runningCents: number };
export type PipeResult = {
  order: "today" | "spec71";
  steps: PipeStep[];
  itemsCents: number;
  /** rentals after the price by hand or the offer (the order's subtotal_cents) */
  rentalsCents: number;
  servicesCents: number;
  feesCents: number;
  deliveryCents: number;
  /** the offer's money off (0 when none or when it adds) */
  offerOffCents: number;
  /** money off of each staff discount, in the order added (positive) */
  discountLines: number[];
  discountsCents: number;
  taxableCents: number;
  /** the rentals' own tax (rentals less untaxed items, plus taxed delivery): what today's code calls the base tax */
  baseTaxCents: number;
  /** the rest of the tax (services, fees and discounts): stored as services_tax_cents */
  servicesTaxCents: number;
  taxCents: number;
  totalCents: number;
  depositCents: number | null;
  paidCents: number;
  balanceCents: number;
};

const sum = (xs: number[]) => xs.reduce((n, x) => n + x, 0);
const itemsOf = (i: PipeInput) => sum(i.lines.map((l) => l.qty * l.unitCents));
const pct = (base: number, p: number | undefined) => Math.round((base * (p ?? 0)) / 100);

function depositOf(total: number, d: PipeInput["deposit"]): number | null {
  if (!d || total <= 0) return null;
  const cents = d.kind === "percent" ? pct(total, d.value) : d.value;
  return Math.max(1, Math.min(total, cents));
}

/** One discount's wanted amount on its base (the same sum as order-discounts.ts centsFor). */
function want(d: PipeDiscount, base: number): number {
  if (d.fixedCents !== undefined && d.fixedCents !== null) return d.fixedCents;
  return d.type === "percent" ? pct(base, d.percent) : Math.min(base, d.amountCents ?? 0);
}

/** Works the discounts out in the order added, never more than `room` together; paid ones keep their amount. */
function discountsOn(ds: PipeDiscount[], room: number, wholeBase: (d: PipeDiscount) => number): number[] {
  let left = Math.max(0, room);
  return ds.map((d) => {
    if (d.lockedCents !== undefined && d.lockedCents !== null) {
      left = Math.max(0, left - d.lockedCents);
      return d.lockedCents;
    }
    const base = d.lineBaseCents !== undefined && d.lineBaseCents !== null ? d.lineBaseCents : wholeBase(d);
    const c = Math.min(want(d, base), left);
    left -= c;
    return c;
  });
}

function closing(r: Omit<PipeResult, "steps" | "depositCents" | "paidCents" | "balanceCents">, i: PipeInput, steps: PipeStep[]): PipeResult {
  const paid = i.paidCents ?? 0;
  const depositCents = depositOf(r.totalCents, i.deposit);
  const balanceCents = r.totalCents + (i.refundDueAgainCents ?? 0) - paid;
  steps.push({ step: "total", label: "Total", amountCents: r.totalCents, runningCents: r.totalCents });
  if (depositCents !== null) steps.push({ step: "deposit", label: "Deposit", amountCents: depositCents, runningCents: r.totalCents });
  steps.push({ step: "paid", label: "Paid", amountCents: -paid, runningCents: r.totalCents - paid });
  steps.push({ step: "balance", label: "Balance", amountCents: balanceCents, runningCents: balanceCents });
  return { ...r, steps, depositCents, paidCents: paid, balanceCents };
}

/**
 * Today's arithmetic, step for step (recalcSubtotal, ensurePriced / totalsWithFee, refreshDiscounts, withServices):
 * rentals = price by hand, or the lines less the one offer; delivery; tax on the rentals (less untaxed items) and
 * taxed delivery; then services and discounts (a whole-order discount counts the rentals and services, plus delivery
 * only when "after delivery"), with their tax added as the difference they make. Used to compare with priceSpec71.
 */
export function priceToday(i: PipeInput): PipeResult {
  const items = itemsOf(i);
  const rentals = i.handPriceCents ?? items - i.offerCents;
  const extra = [...i.services, ...(i.fees ?? [])].filter((s) => s.cents > 0);
  const svc = sum(extra.map((s) => s.cents));
  const svcTaxable = sum(extra.filter((s) => s.taxable).map((s) => s.cents));
  const fee = i.deliveryCents;
  const lines = discountsOn(i.discounts, rentals + fee + svc, (d) => Math.max(0, rentals + svc + (d.afterDelivery ? fee : 0)));
  const disc = sum(lines);
  const discTaxable = sum(lines.filter((_, k) => i.discounts[k].taxable !== false));
  const baseTax = taxOn(rentals - i.untaxedCents + (i.deliveryTaxed ? fee : 0), i.taxPercent);
  const sums = { cents: svc - disc, taxable: svcTaxable - discTaxable };
  const servicesTax = sums.taxable ? taxOn(Math.max(0, rentals + fee + sums.taxable), i.taxPercent) - taxOn(rentals + fee, i.taxPercent) : 0;
  const tax = baseTax + servicesTax;
  const total = rentals + fee + baseTax + sums.cents + servicesTax;
  const steps: PipeStep[] = [];
  let run = 0;
  const add = (step: PipeStepName, label: string, c: number) => steps.push({ step, label, amountCents: c, runningCents: (run += c) });
  add("items", "Items", items);
  if (i.handPriceCents !== null) add("override", "Price by Hand", rentals - items);
  else if (i.offerCents) add("offer", "Offer", -i.offerCents);
  add("delivery", "Delivery", fee);
  add("tax", "Sales Tax on Rentals and Delivery", baseTax);
  if (svc) add("services", "Services and Fees", svc);
  lines.forEach((c, k) => add("discount", i.discounts[k].label ?? "Discount", -c));
  if (servicesTax) add("tax", "Sales Tax on Services and Discounts", servicesTax);
  return closing(
    { order: "today", itemsCents: items, rentalsCents: rentals, servicesCents: sum(i.services.filter((s) => s.cents > 0).map((s) => s.cents)), feesCents: sum((i.fees ?? []).map((s) => s.cents)), deliveryCents: fee, offerOffCents: i.handPriceCents === null ? Math.max(0, i.offerCents) : 0, discountLines: lines, discountsCents: disc, taxableCents: Math.max(0, rentals - i.untaxedCents + (i.deliveryTaxed ? fee : 0) + sums.taxable), baseTaxCents: baseTax, servicesTaxCents: servicesTax, taxCents: tax, totalCents: total },
    i,
    steps,
  );
}

/** The document's order (CR p9 §7.1): items, override and rules, services, delivery, fees, discounts and offers, tax, deposit. */
export function priceSpec71(i: PipeInput): PipeResult {
  const steps: PipeStep[] = [];
  let run = 0;
  const add = (step: PipeStepName, label: string, c: number) => steps.push({ step, label, amountCents: c, runningCents: (run += c) });
  // 1. items
  const items = itemsOf(i);
  add("items", "Items", items);
  // 2. override and rules: a price by hand replaces the rentals (no offer on top); an offer that adds is a duration rule
  const hand = i.handPriceCents !== null;
  const offerOff = hand ? 0 : Math.max(0, i.offerCents);
  const added = hand ? 0 : Math.max(0, -i.offerCents);
  const rentalsBefore = hand ? (i.handPriceCents as number) : items + added;
  if (hand) add("override", "Price by Hand", rentalsBefore - items);
  else if (added) add("override", i.offerNote ?? "Added Day", added);
  // 3. services
  const svcs = i.services.filter((s) => s.cents > 0);
  const svc = sum(svcs.map((s) => s.cents));
  if (svc) add("services", "Services", svc);
  // 4. delivery
  const fee = i.deliveryCents;
  add("delivery", "Delivery", fee);
  // 5. fees
  const fees = (i.fees ?? []).filter((s) => s.cents > 0);
  const feesCents = sum(fees.map((s) => s.cents));
  if (feesCents) add("fees", "Fees", feesCents);
  // 6. discounts and offers: the offer first (its amount is worked out on the rentals it covers), then staff discounts
  if (offerOff) add("offer", i.offerNote ?? "Offer", -offerOff);
  const rentals = rentalsBefore - offerOff;
  const before = rentals + svc + fee + feesCents;
  const lines = discountsOn(i.discounts, before, () => Math.max(0, before));
  lines.forEach((c, k) => add("discount", i.discounts[k].label ?? "Discount", -c));
  const disc = sum(lines);
  const discTaxable = sum(lines.filter((_, k) => i.discounts[k].taxable !== false));
  // 7. sales tax, once, on the taxable amount
  const taxable = Math.max(0, rentals - i.untaxedCents + sum(svcs.filter((s) => s.taxable).map((s) => s.cents)) + sum(fees.filter((s) => s.taxable).map((s) => s.cents)) + (i.deliveryTaxed ? fee : 0) - discTaxable);
  const tax = taxOn(taxable, i.taxPercent);
  add("tax", "Sales Tax", tax);
  const total = before - disc + tax;
  const baseTax = taxOn(rentals - i.untaxedCents + (i.deliveryTaxed ? fee : 0), i.taxPercent);
  return closing(
    { order: "spec71", itemsCents: items, rentalsCents: rentals, servicesCents: svc, feesCents, deliveryCents: fee, offerOffCents: offerOff, discountLines: lines, discountsCents: disc, taxableCents: taxable, baseTaxCents: baseTax, servicesTaxCents: tax - baseTax, taxCents: tax, totalCents: total },
    i,
    steps,
  );
}

// ---------- the switch and the stored order ----------

type Exec = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/** A switch read in the caller's own transaction (the same way pricesFrozen reads lockLinePricesWhenConfirmed). */
export async function rawSwitchOn(exec: Exec, key: string): Promise<boolean> {
  const row = (await exec.execute(sql`SELECT value FROM app_settings WHERE key = ${key} LIMIT 1`)).rows[0] as { value?: unknown } | undefined;
  const v = row?.value && typeof row.value === "object" && "value" in (row.value as object) ? (row.value as { value: unknown }).value : row?.value;
  return v === true || v === "true" || v === "on";
}

export const pricingOrderSpec71On = (exec: Exec) => rawSwitchOn(exec, "pricingOrderSpec71");

type OrderRow = { id: number; subtotal_cents: number; delivery_fee_cents: number; tax_percent: string | null; tax_cents: number; total_cents: number | null; services_cents: number; services_tax_cents: number; offer_discount_cents: number; offer_note: string | null; hand_price_cents: number | null; paid_cents: number; refund_due_again_cents: number | null; payment_group_id: number | null };

/** The stored order as the pipeline's input (lines, offer, hand price, services, discounts with how each was set, delivery, tax). */
export async function pipelineInputFor(exec: Exec, orderId: number): Promise<{ input: PipeInput; row: OrderRow; discountIds: number[] } | null> {
  const row = (await exec.execute(sql`SELECT id, subtotal_cents, delivery_fee_cents, tax_percent, tax_cents, total_cents, services_cents, services_tax_cents, offer_discount_cents, offer_note, hand_price_cents, paid_cents, refund_due_again_cents, payment_group_id FROM orders WHERE id = ${orderId}`)).rows[0] as OrderRow | undefined;
  if (!row) return null;
  const lines = (await exec.execute(sql`SELECT oi.id, oi.qty, oi.unit_price_cents, p.name FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ${orderId} ORDER BY oi.id`)).rows as { id: number; qty: number; unit_price_cents: number; name: string }[];
  const svc = (await exec.execute(sql`SELECT id, name, amount_cents, taxable, locked_at FROM order_services WHERE order_id = ${orderId} ORDER BY created_at, id`)).rows as { id: number; name: string; amount_cents: number; taxable: boolean; locked_at: unknown }[];
  const { discountSpecs, discountBase } = await import("@/lib/order-discounts");
  const discounts = svc.filter((s) => Number(s.amount_cents) < 0);
  const specs = discounts.length ? await discountSpecs(orderId, exec as never) : new Map();
  const sub = Number(row.subtotal_cents);
  const fee = Number(row.delivery_fee_cents ?? 0);
  const pipeDiscounts: PipeDiscount[] = [];
  for (const d of discounts) {
    const spec = specs.get(Number(d.id));
    const cents = -Number(d.amount_cents);
    const lineBase = spec?.lineId ? await discountBase(exec as never, orderId, spec, { subtotalCents: sub, deliveryFeeCents: fee }) : null;
    pipeDiscounts.push({
      label: "Discount",
      type: spec?.type === "percent" ? "percent" : "amount",
      amountCents: spec?.amountCents,
      percent: spec?.percent,
      lineBaseCents: spec?.lineId ? lineBase : null,
      afterDelivery: Boolean(spec?.afterDelivery),
      lockedCents: d.locked_at ? cents : null,
      // no spec, or a line discount whose line is gone: it keeps its amount (as refreshDiscounts does)
      fixedCents: !spec || (spec.lineId && lineBase === null) ? cents : null,
      taxable: d.taxable !== false,
    });
  }
  const { orderUntaxedCents } = await import("@/lib/orders");
  const free = (await exec.execute(sql`SELECT value FROM app_settings WHERE key = 'deliveryTaxFree' LIMIT 1`)).rows[0] as { value?: unknown } | undefined;
  const { taxedDelivery } = await import("@/lib/y-options");
  const st = (await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('depositOn', 'depositKind', 'depositValue', 'depositWords')`)).rows as { key: string; value: unknown }[];
  const sx = Object.fromEntries(st.map((r) => [r.key, r.value]));
  const { depositActive, depositRule } = await import("@/lib/deposit-rules");
  const dr = depositRule(sx);
  const input: PipeInput = {
    lines: lines.map((l) => ({ label: String(l.name), qty: Number(l.qty), unitCents: Number(l.unit_price_cents) })),
    offerCents: Number(row.offer_discount_cents ?? 0),
    offerNote: row.offer_note,
    handPriceCents: row.hand_price_cents === null || row.hand_price_cents === undefined ? null : Number(row.hand_price_cents),
    services: svc.filter((s) => Number(s.amount_cents) > 0).map((s) => ({ name: String(s.name), cents: Number(s.amount_cents), taxable: s.taxable !== false })),
    deliveryCents: fee,
    deliveryTaxed: taxedDelivery(1, { deliveryTaxFree: free?.value }) === 1,
    discounts: pipeDiscounts,
    untaxedCents: await orderUntaxedCents(exec as never, orderId, sub),
    taxPercent: String(row.tax_percent ?? "0"),
    deposit: depositActive(sx) && dr.kind !== "perItem" ? { kind: dr.kind, value: dr.value } : null, // A57: a per-item deposit is not a total rule
    paidCents: Number(row.paid_cents ?? 0),
    refundDueAgainCents: Number(row.refund_due_again_cents ?? 0),
  };
  return { input, row, discountIds: discounts.map((d) => Number(d.id)) };
}

/**
 * Switch On: the order's discount lines, tax and total are set from the document's order. Called where today's code
 * has just priced the order (before the tax set by hand is put back). Off, not priced yet, or priced by an amount with
 * no tax rate: nothing. A booking whose tax the Owner rounds once per booking keeps that rounding's cent.
 */
export async function applyPricingOrderSpec71(exec: Exec, orderId: number): Promise<boolean> {
  if (!(await pricingOrderSpec71On(exec))) return false;
  const got = await pipelineInputFor(exec, orderId);
  if (!got || got.row.total_cents === null || got.row.tax_percent === null) return false;
  const { input, row, discountIds } = got;
  // an order with no item lines (an Owner custom charge, or an amount set by hand) keeps its amount, as today
  if (!input.lines.length && input.handPriceCents === null) return false;
  const r = priceSpec71(input);
  // a discount whose amount the document's order changes (a whole-order discount now counts the delivery)
  for (const [k, id] of discountIds.entries()) {
    const want = -r.discountLines[k];
    const cur = (await exec.execute(sql`SELECT amount_cents FROM order_services WHERE id = ${id}`)).rows[0] as { amount_cents: number } | undefined;
    if (cur && Number(cur.amount_cents) !== want && !input.discounts[k].lockedCents) {
      await exec.execute(sql`UPDATE order_services SET amount_cents = ${want}, updated_at = now() WHERE id = ${id}`);
      await exec.execute(sql`INSERT INTO audit_log (user_id, action, entity_type, entity_id, before, after) VALUES (NULL, 'order.discount_recalculated', 'order', ${String(orderId)}, ${JSON.stringify({ id, cents: -Number(cur.amount_cents), why: "pricingOrderSpec71" })}::jsonb, ${JSON.stringify({ id, cents: -want })}::jsonb)`);
    }
  }
  // Books B-25 / taxRounding perBooking: a day of a booking keeps the cent its booking's rounding gave its rentals' tax
  let keep = 0;
  if (row.payment_group_id !== null) {
    const opts = (await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('taxRounding', 'taxRoundPerBooking')`)).rows as { key: string; value: unknown }[];
    const o = Object.fromEntries(opts.map((x) => [x.key, typeof x.value === "string" ? x.value : (x.value as { value?: unknown } | null)?.value ?? x.value]));
    if (o.taxRounding === "perBooking" || o.taxRoundPerBooking === "on") keep = Number(row.tax_cents) - Number(row.services_tax_cents ?? 0) - r.baseTaxCents;
  }
  const tax = r.taxCents + keep;
  const total = r.totalCents + keep;
  const services = r.servicesCents + r.feesCents - r.discountsCents;
  if (Number(row.tax_cents) === tax && Number(row.total_cents) === total && Number(row.services_cents) === services && Number(row.services_tax_cents) === r.servicesTaxCents) return false;
  await exec.execute(sql`UPDATE orders SET tax_cents = ${tax}, total_cents = ${total}, services_cents = ${services}, services_tax_cents = ${r.servicesTaxCents}, updated_at = now() WHERE id = ${orderId}`);
  return true;
}

/** The order's price both ways (today's steps and the document's), for the comparison list. Null = no such order. */
export async function comparePricingOrders(exec: Exec, orderId: number): Promise<{ today: PipeResult; spec71: PipeResult; differenceCents: number } | null> {
  const got = await pipelineInputFor(exec, orderId);
  if (!got) return null;
  const today = priceToday(got.input);
  const spec71 = priceSpec71(got.input);
  return { today, spec71, differenceCents: spec71.totalCents - today.totalCents };
}

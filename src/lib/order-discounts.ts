import { asc, eq, and, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { parseMoneyToCents } from "@/lib/money";
import { taxOn } from "@/lib/pricing";

/**
 * Discounts on an order (Abraham, Dec 2, 2026, URGENT): staff add a discount to any order in Admin (the order page,
 * New Booking and Edit Order). Each discount is:
 * - a dollar amount (two decimals) or a percent (0 to 100);
 * - on the whole order (default) or on one chosen line item;
 * - worked out before the delivery fee (default) or after it (the percent then counts the delivery fee too);
 * - with an optional reason, shown to the customer as "Discount" plus the reason.
 * Several discounts can be on one order, each with its own remove (X). The order never goes below $0. Sales tax is
 * worked out again on the discounted amount. A promo or offer already on the order comes first; a discount counts on
 * what is left after it, and both lines show.
 *
 * Money: a discount never charges, refunds or voids anything. On an order already paid in full it leaves a credit owed
 * to the customer, shown on the order; any refund stays the Owner's own step (Refund), as today. The payment link
 * always asks for the balance as it is now, so a customer never pays the old, higher total.
 *
 * Stored as a line of the order's services with a negative amount (a service is never below $0), so it shows on every
 * page, text, email, invoice, receipt and in Books exactly like the service lines do. How it was set (dollars or
 * percent, which line, before or after delivery) is kept in the activity log row that records who added it and when.
 */
export type DiscountType = "amount" | "percent";
export type DiscountSpec = { type: DiscountType; amountCents?: number; percent?: number; lineId?: number | null; /** the line's item (audit Dec 3, 2026: lines get new ids when an order is edited) */ productId?: number; afterDelivery: boolean; reason: string | null; coupon?: string; /** Main proof 3 (discountAfterTaxOn): taken off after the sales tax */ afterTax?: boolean };
export type DiscountInput = { type: string; value: string; lineId?: string | number | null; afterDelivery?: boolean; reason?: string; coupon?: string; afterTax?: boolean };

export const DISCOUNT_NAME = "Discount";
export const DISCOUNT_REASON_MAX = 120;
export const isDiscount = (s: { amountCents: number }) => s.amountCents < 0;

export class DiscountError extends Error {}

/** Checks a discount the way staff typed it. */
export function parseDiscount(i: DiscountInput): { ok: true; spec: DiscountSpec } | { ok: false; message: string } {
  const type: DiscountType = i.type === "percent" ? "percent" : "amount";
  const raw = String(i.value ?? "").trim().replace(/^\$/, "").replace(/%$/, "").trim();
  const reason = String(i.reason ?? "").replace(/\s+/g, " ").trim();
  if (reason.length > DISCOUNT_REASON_MAX) return { ok: false, message: `The reason can be at most ${DISCOUNT_REASON_MAX} letters.` };
  if (/[<>]/.test(reason)) return { ok: false, message: "The reason: plain words, without < or >." };
  const lineId = i.lineId === null || i.lineId === undefined || String(i.lineId) === "" || String(i.lineId) === "order" ? null : Number(i.lineId);
  if (lineId !== null && !(Number.isInteger(lineId) && lineId > 0)) return { ok: false, message: "Choose the line the discount is for, or the whole order." };
  const base = { lineId, afterDelivery: Boolean(i.afterDelivery), reason: reason || null };
  if (type === "percent") {
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw)) return { ok: false, message: "Write the percent as a number from 0 to 100 (for example 10)." };
    const percent = Number(raw);
    if (!(percent > 0) || percent > 100) return { ok: false, message: "The percent must be more than 0 and at most 100." };
    return { ok: true, spec: { type, percent, ...base } };
  }
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(raw)) return { ok: false, message: "Write the amount in dollars and cents (for example 25.00)." };
  const amountCents = parseMoneyToCents(raw.replace(/,/g, ""));
  if (!amountCents || amountCents <= 0) return { ok: false, message: "The discount must be more than $0.00." };
  if (amountCents > 10_000_000) return { ok: false, message: "That discount is too large. Check the number of zeros." };
  return { ok: true, spec: { type, amountCents, ...base } };
}

type Exec = Pick<typeof db, "select" | "execute" | "update" | "insert" | "delete">;
type Basis = { subtotalCents: number; deliveryFeeCents: number };

/** What the discount counts on (before any other manual discount): the line, or the order (+ delivery when after it). */
export async function discountBase(exec: Pick<typeof db, "select"> & Partial<Pick<typeof db, "execute">>, orderId: number, spec: DiscountSpec, basis: Basis): Promise<number | null> {
  if (spec.lineId) {
    const [l] = await exec.select({ qty: schema.orderItems.qty, unit: schema.orderItems.unitPriceCents, orderId: schema.orderItems.orderId }).from(schema.orderItems).where(eq(schema.orderItems.id, spec.lineId)).limit(1);
    if (l && l.orderId === orderId) return l.qty * l.unit;
    // Audit (Dec 3, 2026): Edit Order saves the lines again with new ids; the discount follows its item
    if (spec.productId) {
      const ls = await exec.select({ qty: schema.orderItems.qty, unit: schema.orderItems.unitPriceCents }).from(schema.orderItems).where(and(eq(schema.orderItems.orderId, orderId), eq(schema.orderItems.productId, spec.productId)));
      return ls.reduce((n, x) => n + x.qty * x.unit, 0);
    }
    return null; // an older discount without its item: kept as it is
  }
  const svc = await exec.select({ a: schema.orderServices.amountCents }).from(schema.orderServices).where(eq(schema.orderServices.orderId, orderId));
  const services = svc.filter((s) => s.a > 0).reduce((n, s) => n + s.a, 0);
  // New plan CR-12 (switch pricingOrderSpec71, Off = today): discounts come after delivery and fees, so a whole-order
  // discount always counts the delivery too
  const afterDelivery = spec.afterDelivery || (exec.execute ? await (await import("@/lib/price-pipeline")).pricingOrderSpec71On(exec as never) : false);
  return Math.max(0, basis.subtotalCents + services + (afterDelivery ? basis.deliveryFeeCents : 0));
}

/** The order before tax, without any manual discount: the most all discounts together can take off ($0 floor). */
export async function discountRoom(exec: Pick<typeof db, "select">, orderId: number, basis: Basis): Promise<number> {
  const svc = await exec.select({ a: schema.orderServices.amountCents }).from(schema.orderServices).where(eq(schema.orderServices.orderId, orderId));
  return Math.max(0, basis.subtotalCents + basis.deliveryFeeCents + svc.filter((s) => s.a > 0).reduce((n, s) => n + s.a, 0));
}

export function centsFor(spec: DiscountSpec, base: number): number {
  return spec.type === "percent" ? Math.round((base * (spec.percent ?? 0)) / 100) : Math.min(base, spec.amountCents ?? 0);
}

/** How each discount of an order was set (from the activity log), by its line id. */
export async function discountSpecs(orderId: number, exec: Pick<typeof db, "execute"> = db): Promise<Map<number, DiscountSpec>> {
  const rows = (await exec.execute(sql`SELECT after FROM audit_log WHERE action = 'order.discount_added' AND entity_type = 'order' AND entity_id = ${String(orderId)} ORDER BY id`)).rows as { after: unknown }[];
  const m = new Map<number, DiscountSpec>();
  for (const r of rows) {
    const a = (typeof r.after === "string" ? JSON.parse(r.after) : r.after) as { id?: number; spec?: DiscountSpec } | null;
    if (a?.id && a.spec) m.set(a.id, a.spec);
  }
  return m;
}

/**
 * Works every unpaid discount out again on the order as it is now (after items, delivery or another discount changed),
 * in the order they were added, so a percent stays right and the order never goes below $0. A discount that was
 * already paid for keeps its amount (a paid order's price does not change).
 */
export async function refreshDiscounts(exec: Exec, orderId: number, basis?: Basis): Promise<void> {
  const rows = await exec.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, orderId)).orderBy(asc(schema.orderServices.createdAt), asc(schema.orderServices.id));
  const discounts = rows.filter(isDiscount);
  if (!discounts.length) return;
  let b = basis;
  if (!b) {
    const [o] = await exec.select({ s: schema.orders.subtotalCents, f: schema.orders.deliveryFeeCents }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    if (!o) return;
    b = { subtotalCents: o.s, deliveryFeeCents: o.f };
  }
  const specs = await discountSpecs(orderId, exec);
  let left = await discountRoom(exec, orderId, b);
  for (const d of discounts) {
    if (d.lockedAt) {
      left = Math.max(0, left + d.amountCents);
      continue;
    }
    const spec = specs.get(d.id);
    const base = spec ? await discountBase(exec, orderId, spec, b) : null;
    const want = spec && base !== null ? centsFor(spec, base) : -d.amountCents;
    const cents = Math.min(want, left);
    left -= cents;
    if (-cents !== d.amountCents) {
      await exec.update(schema.orderServices).set({ amountCents: -cents, updatedAt: new Date() }).where(eq(schema.orderServices.id, d.id));
      // audit (Dec 3, 2026): every change of a discount's amount is in the activity log
      await exec.insert(schema.auditLog).values({ userId: null, action: "order.discount_recalculated", entityType: "order", entityId: String(orderId), before: { id: d.id, cents: -d.amountCents }, after: { id: d.id, cents } });
    }
  }
}

const money = (c: number) => `${c < 0 ? "-" : ""}$${(Math.abs(c) / 100).toFixed(2)}`;
export const discountLabel = (spec: Pick<DiscountSpec, "type" | "percent">, cents: number) => (spec.type === "percent" ? `${spec.percent}% (${money(cents)})` : money(cents));

async function whoName(exec: Pick<typeof db, "select">, userId: number | null): Promise<string> {
  if (!userId) return "Owner";
  const [u] = await exec.select({ name: schema.adminUsers.name }).from(schema.adminUsers).where(eq(schema.adminUsers.id, userId)).limit(1);
  return u?.name ?? "Staff";
}

/** Adds a discount (the permission is checked by the caller). Returns the amount taken off, in cents. */
/**
 * New plan WF-6-13 (Website-First p.7: "require a reason and permission for manual price/tax override", Dec 3, 2026):
 * with the Owner's switch overrideReasonRequiredOn on, every discount needs a reason (Off = optional, as today).
 */
export const DISCOUNT_REASON_NEEDED = "Enter the reason for the discount. A reason is needed for every discount.";
export function discountReasonRefusal(st: Record<string, unknown>, reason: string | null | undefined): string | null {
  return st.overrideReasonRequiredOn === true && !String(reason ?? "").trim() ? DISCOUNT_REASON_NEEDED : null;
}

export async function addDiscount(orderId: number, input: DiscountInput, userId: number | null, opts: { maxCents?: number | null } = {}): Promise<{ cents: number; serviceId: number }> {
  const settings = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  // New plan WF-6-8: a coupon code sets the type and amount from the Owner's list
  let couponCode: string | undefined;
  let couponFound: import("@/lib/coupons").Coupon | undefined;
  const { couponRuleRefusal, couponLines, couponRulesOn, perUnitValue } = await import("@/lib/coupons");
  if (String(input.coupon ?? "").trim()) {
    const { findCoupon } = await import("@/lib/coupons");
    // A coupon with conditions is refused here while couponRulesOn is Off; with it on, they are checked below
    const f = findCoupon(settings, String(input.coupon), new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }));
    if (!f.ok) throw new DiscountError(f.message);
    couponCode = f.coupon.code;
    couponFound = f.coupon;
    input = { ...input, type: f.coupon.type, value: f.coupon.value };
  }
  const p = parseDiscount(input);
  if (!p.ok) throw new DiscountError(p.message);
  const spec: DiscountSpec = { ...(couponCode ? { ...p.spec, coupon: couponCode } : p.spec), ...(input.afterTax ? { afterTax: true } : {}) };
  const needReason = discountReasonRefusal(settings, spec.reason);
  if (needReason) throw new DiscountError(needReason);
  const { syncServiceTotals } = await import("@/lib/order-services");
  return db.transaction(async (tx) => {
    const r = await tx.execute(sql`SELECT id, status, subtotal_cents, delivery_fee_cents FROM orders WHERE id = ${orderId} FOR UPDATE`);
    const o = r.rows[0] as { id: number; status: string; subtotal_cents: number; delivery_fee_cents: number } | undefined;
    if (!o) throw new DiscountError("Order not found.");
    if (o.status === "CANCELLED") throw new DiscountError("This order is cancelled. A discount cannot be added.");
    const basis = { subtotalCents: Number(o.subtotal_cents), deliveryFeeCents: Number(o.delivery_fee_cents) };
    // audit (Dec 3, 2026): a coupon is used once on an order (a removed one can be added again)
    if (spec.coupon) {
      const specs = await discountSpecs(orderId, tx as never);
      const live = await tx.select({ id: schema.orderServices.id }).from(schema.orderServices).where(and(eq(schema.orderServices.orderId, orderId), sql`${schema.orderServices.amountCents} < 0`));
      if (live.some((d) => specs.get(d.id)?.coupon === spec.coupon)) throw new DiscountError(`The coupon ${spec.coupon} is already on this order.`);
      // Coupon conditions (couponRulesOn, Off = today; Main proof 2 CR-B60 and Main proof 3 A170-A174, one module):
      // start date, use limits in all and per customer, minimum spend, customers, items, weekdays and per unit
      if (couponFound?.rules && couponRulesOn(settings)) {
        const lr = await tx.execute(sql`SELECT oi.product_id, p.name, oi.qty, oi.qty * oi.unit_price_cents AS cents FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ${orderId} ORDER BY oi.id`);
        const ls = (lr.rows as { product_id: number; name: string; qty: number | string; cents: number | string }[]).map((x) => ({ productId: Number(x.product_id), name: String(x.name), qty: Number(x.qty), cents: Number(x.cents) }));
        const od = (await tx.execute(sql`SELECT o.event_date::text AS d, o.customer_id, c.phone FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = ${orderId}`)).rows[0] as { d: string; customer_id: number | null; phone: string | null };
        const used = (await tx.execute(sql`SELECT COUNT(DISTINCT a.entity_id)::int AS n, COUNT(DISTINCT a.entity_id) FILTER (WHERE o.customer_id IS NOT NULL AND o.customer_id = ${od.customer_id})::int AS mine FROM audit_log a LEFT JOIN orders o ON o.id::text = a.entity_id WHERE a.action = 'order.discount_added' AND a.entity_type = 'order' AND a.after->'spec'->>'coupon' = ${spec.coupon}`)).rows[0] as { n: number; mine: number };
        const co = { eventDate: String(od.d).slice(0, 10), rentalsCents: ls.reduce((n, l) => n + l.cents, 0), lines: ls, customerPhone: od.phone, usedInAll: Number(used.n), usedByCustomer: Number(used.mine) };
        const no = couponRuleRefusal(settings, couponFound, co, new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }));
        if (no) throw new DiscountError(no);
        const pu = perUnitValue(couponFound, co);
        if (pu !== null && spec.type === "amount") spec.amountCents = Math.round(Number(pu) * 100);
        else if (couponFound.rules.items.length && spec.type === "percent" && !spec.lineId) {
          const base = couponLines(couponFound, co).reduce((n, l) => n + l.cents, 0);
          spec.type = "amount";
          spec.amountCents = Math.round((base * (spec.percent ?? 0)) / 100);
          delete spec.percent;
        }
      }
    }
    // Main proof 3 (discountAfterTaxOn, Off = today: every discount lowers the taxed amount): with the switch on, a new
    // discount is saved as a non-taxed line, so it lowers the total but not the sales tax (checklist A131)
    const afterTax = settings.discountAfterTaxOn === true || settings.discountAfterTaxOn === "true";
    if (afterTax) spec.afterTax = true;
    if (spec.lineId) {
      const [l] = await tx.select({ orderId: schema.orderItems.orderId, productId: schema.orderItems.productId }).from(schema.orderItems).where(eq(schema.orderItems.id, spec.lineId)).limit(1);
      if (!l || l.orderId !== orderId) throw new DiscountError("That line is not on this order.");
      spec.productId = l.productId;
    }
    const existing = await tx.select({ a: schema.orderServices.amountCents }).from(schema.orderServices).where(and(eq(schema.orderServices.orderId, orderId), sql`${schema.orderServices.amountCents} < 0`));
    const left = Math.max(0, (await discountRoom(tx, orderId, basis)) + existing.reduce((n, x) => n + x.a, 0));
    const cents = Math.min(centsFor(spec, (await discountBase(tx, orderId, spec, basis)) ?? 0), left);
    if (opts.maxCents) {
      // Audit (Dec 3, 2026): the Secretary's most is for the order (all discounts staff other than the Owner added), not each one
      const r2 = await tx.execute(sql`SELECT COALESCE(SUM(-s.amount_cents), 0)::int AS n FROM order_services s JOIN admin_users u ON u.id = s.created_by WHERE s.order_id = ${orderId} AND s.amount_cents < 0 AND u.role <> 'owner'`);
      const given = Number((r2.rows[0] as { n?: number } | undefined)?.n ?? 0);
      if (given + cents > opts.maxCents) throw new DiscountError(`The Secretary can give a discount of up to ${money(opts.maxCents)}${given ? ` on an order (${money(given)} is already given)` : ""}. Ask the Owner for a bigger one.`);
    }
    if (cents <= 0) throw new DiscountError(left <= 0 ? "The order is already at $0.00, so no more discount can be added." : "This discount comes to $0.00. Check the amount or percent.");
    const [row] = await tx
      .insert(schema.orderServices)
      .values({ orderId, name: DISCOUNT_NAME, amountCents: -cents, note: spec.reason, showNoteOnReceipt: Boolean(spec.reason), taxable: !afterTax, createdBy: userId })
      .returning();
    await syncServiceTotals(tx, orderId);
    const who = await whoName(tx, userId);
    const line = spec.lineId ? (await tx.select({ name: schema.products.name }).from(schema.orderItems).innerJoin(schema.products, eq(schema.products.id, schema.orderItems.productId)).where(eq(schema.orderItems.id, spec.lineId)).limit(1))[0]?.name ?? "a line" : null;
    await tx.insert(schema.auditLog).values({ userId, action: "order.discount_added", entityType: "order", entityId: String(orderId), after: { id: row.id, cents, spec, by: who } as never });
    const [st] = await tx.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    await tx.insert(schema.orderStatusHistory).values({ orderId, fromStatus: null, toStatus: st?.status ?? "CONFIRMED", userId, reason: `Discount added: ${discountLabel(spec, cents)}${line ? ` on ${line}` : " on the order"}${spec.afterDelivery ? " (after delivery)" : ""}${spec.coupon ? `, coupon ${spec.coupon}` : ""}${spec.reason ? `, reason: ${spec.reason}` : ""} by ${who}`.slice(0, 1000) });
    return { cents, serviceId: row.id };
  });
}

export async function removeDiscount(orderId: number, serviceId: number, userId: number | null): Promise<void> {
  const { syncServiceTotals } = await import("@/lib/order-services");
  await db.transaction(async (tx) => {
    const [d] = await tx.select().from(schema.orderServices).where(eq(schema.orderServices.id, serviceId)).limit(1);
    if (!d || d.orderId !== orderId || !isDiscount(d)) throw new DiscountError("That discount is not on this order.");
    await tx.delete(schema.orderServices).where(eq(schema.orderServices.id, serviceId));
    await refreshDiscounts(tx, orderId);
    await syncServiceTotals(tx, orderId);
    const who = await whoName(tx, userId);
    await tx.insert(schema.auditLog).values({ userId, action: "order.discount_removed", entityType: "order", entityId: String(orderId), before: { id: serviceId, cents: -d.amountCents, reason: d.note, wasPaid: Boolean(d.lockedAt) } as never });
    const [st] = await tx.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
    await tx.insert(schema.orderStatusHistory).values({ orderId, fromStatus: null, toStatus: st?.status ?? "CONFIRMED", userId, reason: `Discount removed: ${money(-d.amountCents)}${d.note ? ` (${d.note})` : ""} by ${who}`.slice(0, 1000) });
  });
}

/** The discounts on an order, newest last, with how each was set and who added it (for the order page). */
export async function listDiscounts(orderId: number) {
  const rows = (await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, orderId)).orderBy(asc(schema.orderServices.createdAt), asc(schema.orderServices.id))).filter(isDiscount);
  const specs = await discountSpecs(orderId);
  const adds = (await db.execute(sql`SELECT after, created_at FROM audit_log WHERE action = 'order.discount_added' AND entity_id = ${String(orderId)} ORDER BY id`)).rows as { after: unknown; created_at: string | Date }[];
  const meta = new Map<number, { by: string; at: Date }>();
  for (const a of adds) {
    const v = (typeof a.after === "string" ? JSON.parse(a.after) : a.after) as { id?: number; by?: string };
    if (v?.id) meta.set(v.id, { by: v.by ?? "Staff", at: new Date(a.created_at) });
  }
  return rows.map((r) => ({ id: r.id, cents: -r.amountCents, reason: r.note, paid: Boolean(r.lockedAt), spec: specs.get(r.id) ?? null, by: meta.get(r.id)?.by ?? "Staff", at: meta.get(r.id)?.at ?? r.createdAt }));
}

/** Credit owed to the customer: paid more than the total now (after a discount on a paid order). Never refunded by itself. */
export function creditOwedCents(o: { totalCents: number | null; subtotalCents: number; paidCents: number; refundedCents?: number | null; refundDueAgainCents?: number | null }): number {
  // Audit (Dec 3, 2026): money kept (paid less refunded) above the total. A refund "added back to the balance due" is
  // already out of the money kept, so it is not counted again on top of the total.
  const total = o.totalCents ?? o.subtotalCents;
  return Math.max(0, o.paidCents - (o.refundedCents ?? 0) - total);
}

/**
 * Who may add or remove a discount (Abraham, Dec 2, 2026): the Owner always; a Secretary (or a role made from it) only
 * when the Owner's switch "Secretary can add discounts" is on (default Off), and only up to the Secretary's maximum;
 * Delivery never. Null = allowed, else the reason.
 */
export async function discountRefusal(staff: { userId: number | null; role: string }, st: Record<string, unknown>, cents?: number): Promise<string | null> {
  if (staff.role === "owner") return null;
  if (staff.role !== "secretary") return "Only the Owner (or the Secretary, when the Owner allows it) can add or remove a discount.";
  if (!(st.officeDiscountsOn === true || st.officeDiscountsOn === "true")) return "Only the Owner can add or remove a discount. (The Owner can allow the Secretary in All Settings: Secretary can add discounts.)";
  if (cents !== undefined) {
    const max = parseMoneyToCents(String(st.officeDiscountMax ?? "").replace(/[$,\s]/g, "")) ?? 0;
    if (max > 0 && cents > max) return `The Secretary can give a discount of up to ${money(max)}. Ask the Owner for a bigger one.`;
  }
  return null;
}


/**
 * The New Booking live total with a discount typed on the form (before saving): the same math as the saved order
 * (after any offer, the $0 floor, sales tax again on the lower amount). The saved order is always worked out exactly.
 */
export function quoteWithDiscount<Q extends { subtotalCents: number; deliveryCents: number | null; taxCents: number | null; taxPercent: number | null; totalCents: number | null; setup?: { cents: number } }>(q: Q, input: DiscountInput | null | undefined): Q & { discountCents?: number; discountProblem?: string } {
  if (!input || !String(input.value ?? "").trim()) return q;
  const p = parseDiscount({ ...input, lineId: null });
  if (!p.ok) return { ...q, discountProblem: p.message };
  const setup = q.setup?.cents ?? 0;
  const fee = q.deliveryCents ?? 0;
  const room = Math.max(0, q.subtotalCents + setup + fee);
  const cents = Math.min(centsFor(p.spec, Math.max(0, q.subtotalCents + setup + (p.spec.afterDelivery ? fee : 0))), room);
  if (q.totalCents == null || q.taxCents == null) return { ...q, discountCents: cents };
  const pct = String(q.taxPercent ?? 0);
  const taxed = q.subtotalCents + fee + setup;
  const lessTax = taxOn(taxed, pct) - taxOn(Math.max(0, taxed - cents), pct);
  return { ...q, discountCents: cents, taxCents: q.taxCents - lessTax, totalCents: Math.max(0, q.totalCents - cents - lessTax) };
}

/** What the order page and Edit Order show in the Discounts box, for this person. */
export async function discountBoxProps(orderId: number, staff: { userId: number | null; role: string }) {
  const { getSettings } = await import("@/lib/settings");
  const { getOrderWithItems } = await import("@/lib/orders");
  const { dualDateTime } = await import("@/lib/dual-date");
  const full = await getOrderWithItems(orderId);
  if (!full) return null;
  const st = (await getSettings()) as unknown as Record<string, unknown>;
  const why = await discountRefusal(staff, st);
  const list = await listDiscounts(orderId);
  const maxCents = parseMoneyToCents(String(st.officeDiscountMax ?? "").replace(/[$,\s]/g, "")) ?? 0;
  const nameOf = (id: number) => full.items.find((i) => i.id === id)?.name ?? "a line";
  const howOf = (x: (typeof list)[number]) => (x.spec ? `${x.spec.coupon ? `Coupon ${x.spec.coupon}: ` : ""}${x.spec.type === "percent" ? `${x.spec.percent}%` : "Dollar amount"} ${x.spec.lineId ? `on ${nameOf(x.spec.lineId)}` : x.spec.afterDelivery ? "on the order, after delivery" : "on the order"}` : "Discount");
  return {
    orderId,
    canEdit: !why,
    why,
    cancelled: full.order.status === "CANCELLED",
    lines: full.items.map((i) => ({ id: i.id, name: i.name, cents: i.qty * i.unitPriceCents })),
    discounts: list.map((x) => ({ id: x.id, cents: x.cents, reason: x.reason, paid: x.paid, how: howOf(x), by: x.by, at: dualDateTime(new Date(x.at)) })),
    creditCents: creditOwedCents(full.order),
    couponsOn: st.couponsOn === true,
    maxNote: staff.role !== "owner" && maxCents > 0 ? `You can give a discount of up to ${money(maxCents)}.` : null,
  };
}

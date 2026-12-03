/**
 * New plan WF-6-8 (Website-First p.7, Dec 3, 2026): coupon codes the Owner sets, applied by staff through Add Discount
 * on an order (the order page and Edit Order). Behind the Owner's switch couponsOn (default Off = no coupon field).
 * The Owner writes one code a line:
 *   SUMMER10 = 10%
 *   WELCOME = $25 until 2027-08-31
 * Staff type the code; the discount's amount comes from the list, so it is the same for everyone. The customer sees
 * the discount line with the reason staff write (as today); the code itself is kept in the order's history.
 */
export type Coupon = {
  code: string;
  type: "amount" | "percent";
  value: string;
  until: string | null;
  /** Main proof CR-B60 (couponRulesOn): the extra conditions written after the amount; absent = none */
  rules?: CouponRules;
};
/**
 * Main proof CR-B60 (Complete Rental p9 §7: "coupons, eligibility windows, minimum spend, usage limits, customer
 * restrictions, selected-item restrictions", "per-unit discounts"; checklist A170-A174). Written after the amount,
 * in any order, and used only while the Owner's switch couponRulesOn is on:
 *   from 2027-06-01          not before that day
 *   min $200                 the order's rentals at least $200
 *   uses 50                  at most 50 orders in all
 *   items 12, 13             only for orders with one of these items
 *   only 8455550101, 8455550102   only for these customers' phone numbers
 *   per unit                 an amount coupon taken off once for each unit of the items (all items when none listed)
 * Example: SPRING = $10 per unit items 12 from 2027-04-01 until 2027-05-31 min $100 uses 20
 */
export type CouponRules = { from?: string; minCents?: number; uses?: number; items?: number[]; only?: string[]; perUnit?: boolean };

const LINE = /^([A-Z0-9]{3,20})\s*=\s*(?:\$\s*(\d{1,6}(?:\.\d{1,2})?)|(\d{1,3}(?:\.\d{1,2})?)\s*%)(?:\s+until\s+(\d{4}-\d{2}-\d{2}))?$/i;
const HEAD = /^([A-Z0-9]{3,20})\s*=\s*(?:\$\s*(\d{1,6}(?:\.\d{1,2})?)|(\d{1,3}(?:\.\d{1,2})?)\s*%)\s+(.+)$/i;
const CLAUSE = /^(?:until\s+(\d{4}-\d{2}-\d{2})|from\s+(\d{4}-\d{2}-\d{2})|min\s+\$\s*(\d{1,6}(?:\.\d{1,2})?)|uses\s+(\d{1,6})|items\s+(\d+(?:\s*,\s*\d+)*)|only\s+(\d{10}(?:\s*,\s*\d{10})*)|per\s+unit)\s*/i;

const realDate = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso; };

/** Main proof CR-B60: the conditions after the amount, or the problem. */
function parseRules(rest: string): { until: string | null; rules: CouponRules } | string {
  let s = rest.trim();
  let until: string | null = null;
  const rules: CouponRules = {};
  while (s) {
    const m = CLAUSE.exec(s);
    if (!m) return `after the amount write only until, from, min, uses, items, only or per unit ("${s.slice(0, 30)}" is not one of them)`;
    if (m[1]) until = m[1];
    else if (m[2]) rules.from = m[2];
    else if (m[3]) rules.minCents = Math.round(Number(m[3]) * 100);
    else if (m[4]) rules.uses = Number(m[4]);
    else if (m[5]) rules.items = m[5].split(",").map((x) => Number(x.trim())).filter((n) => n > 0);
    else if (m[6]) rules.only = m[6].split(",").map((x) => x.trim());
    else rules.perUnit = true;
    s = s.slice(m[0].length);
  }
  for (const d of [until, rules.from]) if (d && !realDate(d)) return `the date ${d} is not a real date`;
  if (rules.uses !== undefined && rules.uses < 1) return "uses must be at least 1";
  return { until, rules };
}

/** The Owner's list, read line by line; problems name the line. */
export function parseCoupons(raw: unknown): { coupons: Coupon[]; problem: string | null } {
  const coupons: Coupon[] = [];
  const lines = String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const [i, l] of lines.entries()) {
    let m = LINE.exec(l);
    let extra: { until: string | null; rules: CouponRules } | null = null;
    if (!m) {
      // Main proof CR-B60: a line with conditions after the amount
      const h = HEAD.exec(l);
      const r = h ? parseRules(h[4]) : null;
      if (h && typeof r === "string") return { coupons, problem: `Line ${i + 1}: ${r}.` };
      if (h && r && typeof r !== "string") {
        m = [h[0], h[1], h[2], h[3], r.until ?? undefined] as unknown as RegExpExecArray;
        extra = r;
      }
    }
    if (!m) return { coupons, problem: `Line ${i + 1} ("${l.slice(0, 40)}"): write a code of 3 to 20 letters or numbers, then = and the amount, for example SUMMER10 = 10% or WELCOME = $25, and if needed "until 2027-08-31".` };
    const code = m[1].toUpperCase();
    if (coupons.some((c) => c.code === code)) return { coupons, problem: `Line ${i + 1}: the code ${code} is listed twice.` };
    if (m[3] !== undefined && !(Number(m[3]) > 0 && Number(m[3]) <= 100)) return { coupons, problem: `Line ${i + 1}: the percent must be more than 0 and at most 100.` };
    if (m[2] !== undefined && !(Number(m[2]) > 0)) return { coupons, problem: `Line ${i + 1}: the amount must be more than $0.` };
    if (m[4] && !realDate(m[4])) return { coupons, problem: `Line ${i + 1}: the date ${m[4]} is not a real date.` };
    if (extra?.rules.perUnit && m[3] !== undefined) return { coupons, problem: `Line ${i + 1}: per unit works with a dollar amount, not a percent.` };
    coupons.push({ code, type: m[3] !== undefined ? "percent" : "amount", value: m[3] ?? m[2], until: m[4] ?? null, ...(extra && Object.keys(extra.rules).length ? { rules: extra.rules } : {}) });
  }
  return { coupons, problem: null };
}

/** The Owner's field check. */
export const checkCoupons = (v: string): string | null => parseCoupons(v).problem;

/** Main proof CR-B60: what the conditions are checked against (the order, its customer and the code's uses so far). */
export type CouponContext = { subtotalCents: number; lines: { productId: number; qty: number }[]; customerPhone: string | null; usedCount: number };

/** The coupon staff typed, checked against the Owner's list on this day (New York date). */
export function findCoupon(s: Record<string, unknown>, typed: string, todayIso: string, ctx?: CouponContext): { ok: true; coupon: Coupon } | { ok: false; message: string } {
  if (s.couponsOn !== true) return { ok: false, message: "Coupons are off. The Owner turns them on in Settings." };
  const code = typed.trim().toUpperCase();
  const c = parseCoupons(s.couponCodes).coupons.find((x) => x.code === code);
  if (!c) return { ok: false, message: `There is no coupon ${code || "with that code"}. Check the spelling.` };
  if (c.until && todayIso > c.until) return { ok: false, message: `The coupon ${c.code} ended on ${c.until}.` };
  if (!c.rules) return { ok: true, coupon: c };
  // Main proof CR-B60: a coupon with conditions works only while couponRulesOn is on, and only when they are met
  if (s.couponRulesOn !== true && s.couponRulesOn !== "true") return { ok: false, message: `The coupon ${c.code} has conditions, and coupon conditions are off. The Owner turns them on in Settings.` };
  if (!ctx) return { ok: false, message: `The coupon ${c.code} needs the order to check its conditions.` };
  const r = c.rules;
  if (r.from && todayIso < r.from) return { ok: false, message: `The coupon ${c.code} starts on ${r.from}.` };
  if (r.minCents !== undefined && ctx.subtotalCents < r.minCents) return { ok: false, message: `The coupon ${c.code} needs rentals of at least $${(r.minCents / 100).toFixed(2)}.` };
  if (r.uses !== undefined && ctx.usedCount >= r.uses) return { ok: false, message: `The coupon ${c.code} was already used ${ctx.usedCount} times, its limit.` };
  if (r.only?.length) {
    const digits = String(ctx.customerPhone ?? "").replace(/\D/g, "").slice(-10);
    if (!r.only.includes(digits)) return { ok: false, message: `The coupon ${c.code} is only for certain customers.` };
  }
  const eligible = r.items?.length ? ctx.lines.filter((l) => r.items!.includes(l.productId)) : ctx.lines;
  if (r.items?.length && !eligible.length) return { ok: false, message: `The coupon ${c.code} is only for certain items, and none is on this order.` };
  if (r.perUnit) {
    const units = eligible.reduce((n, l) => n + l.qty, 0);
    return { ok: true, coupon: { ...c, value: ((Number(c.value) * 100 * units) / 100).toFixed(2) } };
  }
  return { ok: true, coupon: c };
}

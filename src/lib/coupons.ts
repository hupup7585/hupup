/**
 * New plan WF-6-8 (Website-First p.7, Dec 3, 2026): coupon codes the Owner sets, applied by staff through Add Discount
 * on an order (the order page and Edit Order). Behind the Owner's switch couponsOn (default Off = no coupon field).
 * The Owner writes one code a line:
 *   SUMMER10 = 10%
 *   WELCOME = $25 until 2027-08-31
 * Staff type the code; the discount's amount comes from the list, so it is the same for everyone. The customer sees
 * the discount line with the reason staff write (as today); the code itself is kept in the order's history.
 */
export type Coupon = { code: string; type: "amount" | "percent"; value: string; until: string | null; rules?: CouponRules };

/**
 * Main proof 3 (Dec 3, 2026; checklist A170-A174): extra conditions after the code, each after a semicolon, used only
 * while the Owner's switch couponRulesOn is on (Off by default = today: a code works from the day it is listed until its
 * last day, on any order, any number of times):
 *   SUMMER10 = 10% until 2027-08-31; from 2027-06-01; min $200; items Castle Bounce House, #12; days Mon, Tue; uses 50; per customer 1
 * - from: the first day the code works (A170, with until as the last day);
 * - uses / per customer: how many times it can be used in all, and by one customer (A171);
 * - min: the least the rentals must come to (A172);
 * - items: only these items (Catalog name or # and the item number); a percent counts only their lines (A173);
 * - days: only bookings on these weekdays (A174).
 */
export type CouponRules = { from: string | null; minCents: number | null; items: string[]; days: number[]; uses: number | null; perCustomer: number | null };
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export const couponRulesOn = (s: Record<string, unknown>) => s.couponRulesOn === true || s.couponRulesOn === "true";

function parseRules(parts: string[]): CouponRules | string {
  const r: CouponRules = { from: null, minCents: null, items: [], days: [], uses: null, perCustomer: null };
  for (const raw of parts) {
    const p = raw.trim();
    if (!p) continue;
    let m: RegExpExecArray | null;
    if ((m = /^from\s+(\d{4}-\d{2}-\d{2})$/i.exec(p))) {
      if (!realDate(m[1])) return `the date ${m[1]} is not a real date`;
      r.from = m[1];
    } else if ((m = /^min\s+\$?\s*(\d{1,6}(?:\.\d{1,2})?)$/i.exec(p))) r.minCents = Math.round(Number(m[1]) * 100);
    else if ((m = /^items?\s+(.+)$/i.exec(p))) r.items = m[1].split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
    else if ((m = /^days?\s+(.+)$/i.exec(p))) {
      for (const d of m[1].split(",").map((x) => x.trim().toLowerCase().slice(0, 3))) {
        const i = WEEKDAYS.indexOf(d);
        if (i < 0) return `"${d}" is not a weekday (write Mon, Tue, Wed, Thu, Fri, Sat or Sun)`;
        r.days.push(i);
      }
    } else if ((m = /^uses\s+(\d{1,6})$/i.exec(p)) && Number(m[1]) > 0) r.uses = Number(m[1]);
    else if ((m = /^per customer\s+(\d{1,4})$/i.exec(p)) && Number(m[1]) > 0) r.perCustomer = Number(m[1]);
    else return `"${p.slice(0, 40)}" is not a condition (write from 2027-06-01, min $200, items Castle Bounce House, days Mon, Tue, uses 50 or per customer 1)`;
  }
  return r;
}

export type CouponOrder = { eventDate: string; rentalsCents: number; lines: { name: string; productId: number; cents: number }[]; usedInAll: number; usedByCustomer: number };

/** Main proof 3: why a coupon does not fit this order under its extra conditions (null = fits, or the switch is Off). */
export function couponRuleRefusal(s: Record<string, unknown>, c: Coupon, o: CouponOrder, todayIso: string): string | null {
  const r = c.rules;
  if (!couponRulesOn(s) || !r) return null;
  if (r.from && todayIso < r.from) return `The coupon ${c.code} starts on ${r.from}.`;
  if (r.uses !== null && o.usedInAll >= r.uses) return `The coupon ${c.code} was already used ${o.usedInAll} times, its limit.`;
  if (r.perCustomer !== null && o.usedByCustomer >= r.perCustomer) return `This customer already used the coupon ${c.code} ${o.usedByCustomer} times, its limit.`;
  if (r.minCents !== null && o.rentalsCents < r.minCents) return `The coupon ${c.code} needs rentals of at least $${(r.minCents / 100).toFixed(2)}.`;
  if (r.days.length && !r.days.includes(new Date(`${o.eventDate}T12:00:00Z`).getUTCDay())) return `The coupon ${c.code} is only for bookings on ${r.days.map((d) => WEEKDAYS[d][0].toUpperCase() + WEEKDAYS[d].slice(1)).join(", ")}.`;
  if (r.items.length && !couponLines(c, o).length) return `The coupon ${c.code} is only for some items, and none of them is on this order.`;
  return null;
}

/** The order's lines a coupon counts on (all of them without an items condition, or with the switch Off). */
export function couponLines(c: Coupon, o: Pick<CouponOrder, "lines">) {
  const items = c.rules?.items ?? [];
  if (!items.length) return o.lines;
  return o.lines.filter((l) => items.includes(l.name.trim().toLowerCase()) || items.includes(`#${l.productId}`));
}

const LINE = /^([A-Z0-9]{3,20})\s*=\s*(?:\$\s*(\d{1,6}(?:\.\d{1,2})?)|(\d{1,3}(?:\.\d{1,2})?)\s*%)(?:\s+until\s+(\d{4}-\d{2}-\d{2}))?$/i;

const realDate = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso; };

/** The Owner's list, read line by line; problems name the line. */
export function parseCoupons(raw: unknown): { coupons: Coupon[]; problem: string | null } {
  const coupons: Coupon[] = [];
  const lines = String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const [i, whole] of lines.entries()) {
    const [l, ...extra] = whole.split(";").map((x) => x.trim());
    const rules = extra.length ? parseRules(extra) : undefined;
    if (typeof rules === "string") return { coupons, problem: `Line ${i + 1}: ${rules}.` };
    const m = LINE.exec(l);
    if (!m) return { coupons, problem: `Line ${i + 1} ("${l.slice(0, 40)}"): write a code of 3 to 20 letters or numbers, then = and the amount, for example SUMMER10 = 10% or WELCOME = $25, and if needed "until 2027-08-31".` };
    const code = m[1].toUpperCase();
    if (coupons.some((c) => c.code === code)) return { coupons, problem: `Line ${i + 1}: the code ${code} is listed twice.` };
    if (m[3] !== undefined && !(Number(m[3]) > 0 && Number(m[3]) <= 100)) return { coupons, problem: `Line ${i + 1}: the percent must be more than 0 and at most 100.` };
    if (m[2] !== undefined && !(Number(m[2]) > 0)) return { coupons, problem: `Line ${i + 1}: the amount must be more than $0.` };
    if (m[4] && !realDate(m[4])) return { coupons, problem: `Line ${i + 1}: the date ${m[4]} is not a real date.` };
    coupons.push({ code, type: m[3] !== undefined ? "percent" : "amount", value: m[3] ?? m[2], until: m[4] ?? null, ...(rules ? { rules } : {}) });
  }
  return { coupons, problem: null };
}

/** The Owner's field check. */
export const checkCoupons = (v: string): string | null => parseCoupons(v).problem;

/** The coupon staff typed, checked against the Owner's list on this day (New York date). */
export function findCoupon(s: Record<string, unknown>, typed: string, todayIso: string): { ok: true; coupon: Coupon } | { ok: false; message: string } {
  if (s.couponsOn !== true) return { ok: false, message: "Coupons are off. The Owner turns them on in Settings." };
  const code = typed.trim().toUpperCase();
  const c = parseCoupons(s.couponCodes).coupons.find((x) => x.code === code);
  if (!c) return { ok: false, message: `There is no coupon ${code || "with that code"}. Check the spelling.` };
  if (c.until && todayIso > c.until) return { ok: false, message: `The coupon ${c.code} ended on ${c.until}.` };
  return { ok: true, coupon: c };
}

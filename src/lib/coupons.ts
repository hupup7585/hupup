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
 * Coupon conditions, one module (Main proof consolidation, Dec 3, 2026: Main proof 2 CR-B60 and Main proof 3
 * A170-A174 both built these under the same switch; this is the one kept). Complete Rental p9 §7 ("coupons,
 * eligibility windows, minimum spend, usage limits, customer restrictions, selected-item restrictions", "per-unit
 * discounts"). Used only while the Owner's switch couponRulesOn is on. Off by default: a code without conditions works
 * exactly as today, and a code with conditions is refused (never given without its conditions checked).
 *
 * The conditions follow the amount, either with spaces or each after a semicolon:
 *   SPRING = $10 per unit items 12 from 2027-04-01 until 2027-05-31 min $100 uses 20 only 8455550101
 *   SUMMER10 = 10% until 2027-08-31; from 2027-06-01; min $200; items Castle Bounce House, #12; days Mon, Tue; uses 50; per customer 1
 * - from: the first day the code works (until stays the last day) (A170);
 * - uses / per customer: how many orders can use it in all, and how many by one customer (A171);
 * - min: the least the order's rentals must come to (A172);
 * - items: only orders with one of these items (Catalog name, or # and the item number; a bare number after a space is
 *   an item number); a percent then counts only those lines (A173);
 * - days: only bookings on these weekdays (A174);
 * - only: only these customers' phone numbers (10 digits);
 * - per unit: a dollar amount taken off once for each unit of the items (all items when none listed).
 */
export type CouponRules = { from: string | null; minCents: number | null; items: string[]; days: number[]; uses: number | null; perCustomer: number | null; only: string[]; perUnit: boolean };
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
export const couponRulesOn = (s: Record<string, unknown>) => s.couponRulesOn === true || s.couponRulesOn === "true";

const LINE = /^([A-Z0-9]{3,20})\s*=\s*(?:\$\s*(\d{1,6}(?:\.\d{1,2})?)|(\d{1,3}(?:\.\d{1,2})?)\s*%)(?:\s+until\s+(\d{4}-\d{2}-\d{2}))?$/i;
const HEAD = /^([A-Z0-9]{3,20})\s*=\s*(?:\$\s*(\d{1,6}(?:\.\d{1,2})?)|(\d{1,3}(?:\.\d{1,2})?)\s*%)(?:\s+(.*))?$/i;
const DAY = "(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*";
/** One condition at the start of the text (written with spaces: item numbers only, weekdays only). */
const CLAUSE = new RegExp(`^(?:until\\s+(\\d{4}-\\d{2}-\\d{2})|from\\s+(\\d{4}-\\d{2}-\\d{2})|min\\s+\\$?\\s*(\\d{1,6}(?:\\.\\d{1,2})?)|uses\\s+(\\d{1,6})|per\\s+customer\\s+(\\d{1,4})|items?\\s+(\\d+(?:\\s*,\\s*\\d+)*)|days?\\s+(${DAY}(?:\\s*,\\s*${DAY})*)|only\\s+(\\d{10}(?:\\s*,\\s*\\d{10})*)|(per\\s+unit))(?=\\s|$)\\s*`, "i");
const HELP = "write until 2027-08-31, from 2027-06-01, min $200, items Castle Bounce House, days Mon, Tue, uses 50, per customer 1, only 8455550101 or per unit";

const realDate = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso; };
const emptyRules = (): CouponRules => ({ from: null, minCents: null, items: [], days: [], uses: null, perCustomer: null, only: [], perUnit: false });

function addDays(r: CouponRules, list: string): string | null {
  for (const d of list.split(",").map((x) => x.trim().toLowerCase().slice(0, 3))) {
    const i = WEEKDAYS.indexOf(d);
    if (i < 0) return `"${d}" is not a weekday (write Mon, Tue, Wed, Thu, Fri, Sat or Sun)`;
    if (!r.days.includes(i)) r.days.push(i);
  }
  return null;
}

/** Conditions written with spaces after the amount; returns the problem or null. */
function readSpaced(text: string, r: CouponRules, out: { until: string | null }): string | null {
  let s = text.trim();
  while (s) {
    const m = CLAUSE.exec(s);
    if (!m) return `"${s.slice(0, 30)}" is not a condition (${HELP})`;
    if (m[1]) out.until = m[1];
    else if (m[2]) r.from = m[2];
    else if (m[3]) r.minCents = Math.round(Number(m[3]) * 100);
    else if (m[4]) r.uses = Number(m[4]);
    else if (m[5]) r.perCustomer = Number(m[5]);
    else if (m[6]) r.items.push(...m[6].split(",").map((x) => `#${Number(x.trim())}`));
    else if (m[7]) {
      const p = addDays(r, m[7]);
      if (p) return p;
    } else if (m[8]) r.only.push(...m[8].split(",").map((x) => x.trim()));
    else r.perUnit = true;
    s = s.slice(m[0].length);
  }
  return null;
}

/** One condition after a semicolon (item names and weekday lists may have spaces); returns the problem or null. */
function readPart(part: string, r: CouponRules, out: { until: string | null }): string | null {
  const p = part.trim();
  if (!p) return null;
  let m: RegExpExecArray | null;
  if ((m = /^items?\s+(.+)$/i.exec(p))) {
    r.items.push(...m[1].split(",").map((x) => x.trim().toLowerCase()).filter(Boolean).map((x) => (/^\d+$/.test(x) ? `#${Number(x)}` : x)));
    return null;
  }
  if ((m = /^days?\s+(.+)$/i.exec(p))) return addDays(r, m[1]);
  return readSpaced(p, r, out);
}

function parseRules(rest: string, parts: string[]): { until: string | null; rules: CouponRules } | string {
  const r = emptyRules();
  const out = { until: null as string | null };
  const p0 = readSpaced(rest, r, out);
  if (p0) return p0;
  for (const part of parts) {
    const p = readPart(part, r, out);
    if (p) return p;
  }
  for (const d of [out.until, r.from]) if (d && !realDate(d)) return `the date ${d} is not a real date`;
  if (r.uses !== null && r.uses < 1) return "uses must be at least 1";
  if (r.perCustomer !== null && r.perCustomer < 1) return "per customer must be at least 1";
  return { until: out.until, rules: r };
}

const hasRules = (r: CouponRules) => Boolean(r.from || r.minCents !== null || r.items.length || r.days.length || r.uses !== null || r.perCustomer !== null || r.only.length || r.perUnit);

/** The Owner's list, read line by line; problems name the line. */
export function parseCoupons(raw: unknown): { coupons: Coupon[]; problem: string | null } {
  const coupons: Coupon[] = [];
  const lines = String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const [i, whole] of lines.entries()) {
    const [l, ...parts] = whole.split(";").map((x) => x.trim());
    let m = LINE.exec(l);
    let rules: CouponRules | undefined;
    if (!m || parts.length) {
      // A line with conditions after the amount (spaces) and/or after semicolons
      const h = HEAD.exec(l);
      if (h) {
        const r = parseRules(h[4] ?? "", parts);
        if (typeof r === "string") return { coupons, problem: `Line ${i + 1}: ${r}.` };
        m = [h[0], h[1], h[2], h[3], r.until ?? undefined] as unknown as RegExpExecArray;
        if (hasRules(r.rules)) rules = r.rules;
      }
    }
    if (!m) return { coupons, problem: `Line ${i + 1} ("${l.slice(0, 40)}"): write a code of 3 to 20 letters or numbers, then = and the amount, for example SUMMER10 = 10% or WELCOME = $25, and if needed "until 2027-08-31".` };
    const code = m[1].toUpperCase();
    if (coupons.some((c) => c.code === code)) return { coupons, problem: `Line ${i + 1}: the code ${code} is listed twice.` };
    if (m[3] !== undefined && !(Number(m[3]) > 0 && Number(m[3]) <= 100)) return { coupons, problem: `Line ${i + 1}: the percent must be more than 0 and at most 100.` };
    if (m[2] !== undefined && !(Number(m[2]) > 0)) return { coupons, problem: `Line ${i + 1}: the amount must be more than $0.` };
    if (m[4] && !realDate(m[4])) return { coupons, problem: `Line ${i + 1}: the date ${m[4]} is not a real date.` };
    if (rules?.perUnit && m[3] !== undefined) return { coupons, problem: `Line ${i + 1}: per unit works with a dollar amount, not a percent.` };
    coupons.push({ code, type: m[3] !== undefined ? "percent" : "amount", value: m[3] ?? m[2], until: m[4] ?? null, ...(rules ? { rules } : {}) });
  }
  return { coupons, problem: null };
}

/** The Owner's field check. */
export const checkCoupons = (v: string): string | null => parseCoupons(v).problem;

/** What the conditions are checked against: the order, its customer and the code's uses so far. */
export type CouponOrder = {
  eventDate?: string;
  rentalsCents: number;
  lines: { productId: number; qty?: number; name?: string; cents?: number }[];
  customerPhone?: string | null;
  usedInAll: number;
  usedByCustomer?: number;
};

/** The order's lines a coupon counts on (all of them without an items condition). */
export function couponLines<L extends CouponOrder["lines"][number]>(c: Coupon, o: { lines: L[] }): L[] {
  const items = c.rules?.items ?? [];
  if (!items.length) return o.lines;
  return o.lines.filter((l) => items.includes(`#${l.productId}`) || (l.name !== undefined && items.includes(l.name.trim().toLowerCase())));
}

export const COUPON_RULES_OFF = (code: string) => `The coupon ${code} has conditions, and coupon conditions are off. The Owner turns them on in Settings.`;

/** Why a coupon does not fit this order (null = it fits). A coupon with conditions never fits while the switch is Off. */
export function couponRuleRefusal(s: Record<string, unknown>, c: Coupon, o: CouponOrder, todayIso: string): string | null {
  const r = c.rules;
  if (!r) return null;
  if (!couponRulesOn(s)) return COUPON_RULES_OFF(c.code);
  if (r.from && todayIso < r.from) return `The coupon ${c.code} starts on ${r.from}.`;
  if (r.uses !== null && o.usedInAll >= r.uses) return `The coupon ${c.code} was already used ${o.usedInAll} times, its limit.`;
  if (r.perCustomer !== null && (o.usedByCustomer ?? 0) >= r.perCustomer) return `This customer already used the coupon ${c.code} ${o.usedByCustomer} times, its limit.`;
  if (r.minCents !== null && o.rentalsCents < r.minCents) return `The coupon ${c.code} needs rentals of at least $${(r.minCents / 100).toFixed(2)}.`;
  if (r.only.length) {
    const digits = String(o.customerPhone ?? "").replace(/\D/g, "").slice(-10);
    if (!r.only.includes(digits)) return `The coupon ${c.code} is only for certain customers.`;
  }
  if (r.days.length && o.eventDate && !r.days.includes(new Date(`${o.eventDate}T12:00:00Z`).getUTCDay())) return `The coupon ${c.code} is only for bookings on ${r.days.map((d) => WEEKDAYS[d][0].toUpperCase() + WEEKDAYS[d].slice(1)).join(", ")}.`;
  if (r.items.length && !couponLines(c, o).length) return `The coupon ${c.code} is only for certain items, and none of them is on this order.`;
  return null;
}

/** Per unit: the amount once for each unit of the lines the coupon counts on (null = not a per-unit coupon). */
export function perUnitValue(c: Coupon, o: Pick<CouponOrder, "lines">): string | null {
  if (!c.rules?.perUnit) return null;
  const units = couponLines(c, o).reduce((n, l) => n + (l.qty ?? 1), 0);
  return ((Number(c.value) * 100 * units) / 100).toFixed(2);
}

/**
 * The coupon staff typed, checked against the Owner's list on this day (New York date). With the order (ctx) its
 * conditions are checked too and a per-unit amount is worked out; without it (Add Discount checks them inside its
 * transaction) a coupon with conditions is returned as written while couponRulesOn is on.
 */
export function findCoupon(s: Record<string, unknown>, typed: string, todayIso: string, ctx?: CouponOrder): { ok: true; coupon: Coupon } | { ok: false; message: string } {
  if (s.couponsOn !== true) return { ok: false, message: "Coupons are off. The Owner turns them on in Settings." };
  const code = typed.trim().toUpperCase();
  const c = parseCoupons(s.couponCodes).coupons.find((x) => x.code === code);
  if (!c) return { ok: false, message: `There is no coupon ${code || "with that code"}. Check the spelling.` };
  if (c.until && todayIso > c.until) return { ok: false, message: `The coupon ${c.code} ended on ${c.until}.` };
  if (!c.rules) return { ok: true, coupon: c };
  if (!couponRulesOn(s)) return { ok: false, message: COUPON_RULES_OFF(c.code) };
  if (!ctx) return { ok: true, coupon: c };
  const no = couponRuleRefusal(s, c, ctx, todayIso);
  if (no) return { ok: false, message: no };
  const pu = perUnitValue(c, ctx);
  return { ok: true, coupon: pu !== null ? { ...c, value: pu } : c };
}

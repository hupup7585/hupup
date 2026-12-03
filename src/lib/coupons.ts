/**
 * New plan WF-6-8 (Website-First p.7, Dec 3, 2026): coupon codes the Owner sets, applied by staff through Add Discount
 * on an order (the order page and Edit Order). Behind the Owner's switch couponsOn (default Off = no coupon field).
 * The Owner writes one code a line:
 *   SUMMER10 = 10%
 *   WELCOME = $25 until 2027-08-31
 * Staff type the code; the discount's amount comes from the list, so it is the same for everyone. The customer sees
 * the discount line with the reason staff write (as today); the code itself is kept in the order's history.
 */
export type Coupon = { code: string; type: "amount" | "percent"; value: string; until: string | null };

const LINE = /^([A-Z0-9]{3,20})\s*=\s*(?:\$\s*(\d{1,6}(?:\.\d{1,2})?)|(\d{1,3}(?:\.\d{1,2})?)\s*%)(?:\s+until\s+(\d{4}-\d{2}-\d{2}))?$/i;

const realDate = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso; };

/** The Owner's list, read line by line; problems name the line. */
export function parseCoupons(raw: unknown): { coupons: Coupon[]; problem: string | null } {
  const coupons: Coupon[] = [];
  const lines = String(raw ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const [i, l] of lines.entries()) {
    const m = LINE.exec(l);
    if (!m) return { coupons, problem: `Line ${i + 1} ("${l.slice(0, 40)}"): write a code of 3 to 20 letters or numbers, then = and the amount, for example SUMMER10 = 10% or WELCOME = $25, and if needed "until 2027-08-31".` };
    const code = m[1].toUpperCase();
    if (coupons.some((c) => c.code === code)) return { coupons, problem: `Line ${i + 1}: the code ${code} is listed twice.` };
    if (m[3] !== undefined && !(Number(m[3]) > 0 && Number(m[3]) <= 100)) return { coupons, problem: `Line ${i + 1}: the percent must be more than 0 and at most 100.` };
    if (m[2] !== undefined && !(Number(m[2]) > 0)) return { coupons, problem: `Line ${i + 1}: the amount must be more than $0.` };
    if (m[4] && !realDate(m[4])) return { coupons, problem: `Line ${i + 1}: the date ${m[4]} is not a real date.` };
    coupons.push({ code, type: m[3] !== undefined ? "percent" : "amount", value: m[3] ?? m[2], until: m[4] ?? null });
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

/**
 * Payments decisions Y1-Y22 (section A, prices and offers; Abraham's decided list, Dec 3, 2026): the alternatives he
 * listed beside each decision, built as Owner options that start at today's behavior. Each choice's first option is
 * today; each switch starts off; each number or list starts at the value that changes nothing (blank, 0 or 1).
 * Nothing changes until the Owner picks another option in Admin (All settings). No new customer or phone words.
 *
 * Helpers here are pure: callers pass the settings they already read (getSettings, offerSwitches or a raw row).
 */
import { toE164 } from "@/lib/phone";

export const Y_CHOICES = {
  /** Y1: the delivery price base: one flat charge by item kind (today) or the zone price on the delivery map */
  deliveryPriceBase: ["flat", "map"],
  /** Y1: one delivery charge per booking (today) or one for each day of the booking */
  deliveryChargeDays: ["perOrder", "perDay"],
  /** Y2: a house on the line between two zones: the lower price (today) or the higher one */
  zoneLinePrice: ["lower", "higher"],
  /** Y4: the free 4th Sunday gives the rental free (today) or a percent off */
  fourthSundayReward: ["free", "percent"],
  /** Y7: a dollar customer discount on a booking of several days: on every day (today) or once, on the first day */
  dollarDiscountDays: ["perDay", "perBooking"],
  /** Y8: the laser every Nth pack count: gun sets and full sets each counted on their own (today) or all together */
  laserPackCount: ["perGroup", "wholeOrder"],
  /** Y12: ocean balls on the second day: half off (today), full price, or one day only */
  oceanSecondDay: ["halfOff", "fullPrice", "oneDay"],
  /** Y13: two-full-day bookings (Chanukah, Chol Hamoed): every item two days (today) or add-ons at one and a half */
  twoDayAddons: ["fullDays", "addonsHalf"],
} as const;
export type YChoiceKey = keyof typeof Y_CHOICES;
export type YChoice<K extends YChoiceKey> = (typeof Y_CHOICES)[K][number];

/** The Owner's option for `key`, or today's option when the saved value is not one of the options. */
export function yChoice<K extends YChoiceKey>(key: K, s: Record<string, unknown> | null | undefined): YChoice<K> {
  const v = String(s?.[key] ?? "");
  return ((Y_CHOICES[key] as readonly string[]).includes(v) ? v : Y_CHOICES[key][0]) as YChoice<K>;
}

export const yOn = (v: unknown) => v === true || v === "true" || v === "on";
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (d: string) => ISO.test(d) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;
const lines = (raw: unknown) => String(raw ?? "").replace(/\r/g, "").split(/\n|;/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

// ---------- Y1: free delivery from an amount, per-customer delivery prices ----------
/** The rentals amount (cents) from which delivery is free; 0 or blank = off (today). */
export function freeDeliveryOver(s: Record<string, unknown>): number {
  const n = Number(s.deliveryFreeOverCents ?? 0);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** "845-555-1234 = 500" lines: each customer's own delivery price in cents. Bad lines are skipped (the check refuses them). */
export function parsePhoneCents(raw: unknown): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines(raw)) {
    const m = /^(.+?)\s*=\s*(\d{1,7})$/.exec(l);
    const phone = m ? toE164(m[1]) : null;
    if (m && phone) out.set(phone, Number(m[2]));
  }
  return out;
}
export function phoneCentsProblem(v: string): string | null {
  for (const l of lines(v)) {
    const m = /^(.+?)\s*=\s*(\d{1,7})$/.exec(l);
    if (!m || !toE164(m[1])) return `Each line is a phone number, then =, then the delivery price in cents (for example 845-555-1234 = 500). Not understood: ${l}`;
  }
  return v.length <= 5000 ? null : "Up to 5000 characters.";
}

/**
 * The delivery charge after the Y1 and Y3/Y4 options. `fee` = today's charge. Order of the steps: the customer's own
 * price (Owner list), then the free 4th Sunday delivery, then its multiplier, then free delivery over an amount.
 */
export function adjustDelivery(fee: number, o: { phone?: string | null; rentalsCents: number; fourthSunday: boolean }, s: Record<string, unknown>): number {
  if (fee <= 0) return fee;
  let out = fee;
  const own = o.phone ? parsePhoneCents(s.deliveryCustomerCents).get(toE164(o.phone) ?? "") : undefined;
  if (own !== undefined) out = own;
  if (o.fourthSunday && yOn(s.fourthSundayFreeDelivery)) out = 0;
  if (o.fourthSunday) out = Math.round(out * fourthSundayDeliveryTimes(s));
  const over = freeDeliveryOver(s);
  if (over && o.rentalsCents >= over) out = 0;
  return out;
}

// ---------- Y3 ----------
/** The free 4th Sunday's delivery times the usual price (1 = the same price, today; 1 to 3). */
export function fourthSundayDeliveryTimes(s: Record<string, unknown>): number {
  const n = Number(s.fourthSundayDeliveryTimes ?? 1);
  return Number.isFinite(n) && n >= 1 && n <= 3 ? n : 1;
}

// ---------- Y4 ----------
/** Is the free 4th Sunday on for this booking date (the Owner's from and to dates; blank = always, today)? */
export function fourthSundayInRange(eventDate: string, s: Record<string, unknown>): boolean {
  const from = String(s.fourthSundayFrom ?? "").trim();
  const to = String(s.fourthSundayTo ?? "").trim();
  if (realDate(from) && eventDate < from) return false;
  if (realDate(to) && eventDate > to) return false;
  return true;
}
/** The free 4th Sunday's money off: the free rental (today) or the Owner's percent of this Sunday's rentals. */
export function fourthSundayCents(freeCents: number, rentalsCents: number, s: Record<string, unknown>): number {
  if (freeCents <= 0 || yChoice("fourthSundayReward", s) === "free") return freeCents;
  const p = Number(s.fourthSundayPercent ?? 50);
  const pct = Number.isFinite(p) && p > 0 && p <= 100 ? p : 50;
  return Math.min(rentalsCents, Math.round((rentalsCents * pct) / 100));
}

// ---------- Y6 ----------
/** The most percent a Secretary may give (0 = Owner only, today). */
export function secretaryDiscountMax(s: Record<string, unknown>): number {
  const n = Number(s.secretaryDiscountMaxPercent ?? 0);
  return Number.isInteger(n) && n > 0 && n <= 100 ? n : 0;
}
/** Why a Secretary may not save this discount, or null. Percent only, never above the Owner's limit. */
export function secretaryDiscountProblem(d: { kind: string; percent: number | null }, s: Record<string, unknown>): string | null {
  const max = secretaryDiscountMax(s);
  if (!max) return "Only the Owner gives discounts.";
  if (d.kind !== "percent") return "A Secretary may give a percent off only.";
  if (!(d.percent !== null && d.percent > 0 && d.percent <= max)) return `A Secretary may give up to ${max} percent.`;
  return null;
}

/**
 * Website promo codes (Y6): the coupon codes saved on the Discounts page work only with promoCodesOn (off to start). The
 * code the customer typed, matched without regard to capitals; returns the rule's id or null. The box where a customer
 * types it is not built (its words wait for Abraham): nothing reaches a customer until then.
 */
export function promoCodeMatch(code: string | null | undefined, rules: { id: string; on: boolean; who?: string; code?: string }[], s: Record<string, unknown>): string | null {
  if (!yOn(s.promoCodesOn)) return null;
  const c = String(code ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,40}$/.test(c)) return null;
  return rules.find((r) => r.on && r.who === "coupon" && r.code === c)?.id ?? null;
}

// ---------- Y10 ----------
export type PaddleTier = { from: number; to: number; cents: number; start: string; end: string };
const TIER = /^(\d{1,3})\s*(?:-\s*(\d{1,3})|(\+))?\s*=\s*(\d{1,7})(?:\s+from\s+(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2}))?$/i;
/** "1-2 = 6000", "3+ = 4500", "1-2 = 7000 from 2027-06-01 to 2027-08-31": boats from-to at a price in cents, optional season. */
export function parsePaddleTiers(raw: unknown): PaddleTier[] {
  const out: PaddleTier[] = [];
  for (const l of lines(raw)) {
    const m = TIER.exec(l);
    if (!m) continue;
    const from = Number(m[1]);
    const to = m[3] ? 1000 : m[2] ? Number(m[2]) : from;
    if (from < 1 || to < from) continue;
    out.push({ from, to, cents: Number(m[4]), start: m[5] ?? "", end: m[6] ?? "" });
  }
  return out;
}
export function paddleTiersProblem(v: string): string | null {
  for (const l of lines(v)) {
    const m = TIER.exec(l);
    if (!m) return `Each line is the boats (1-2 or 3+), then =, then the price of each in cents, and an optional season (from 2027-06-01 to 2027-08-31). Not understood: ${l}`;
    if (m[2] && Number(m[2]) < Number(m[1])) return `The boats go up, not down: ${l}`;
    if (m[5] && (!realDate(m[5]) || !realDate(m[6]) || m[6] < m[5])) return `The season dates are not right: ${l}`;
  }
  return v.length <= 2000 ? null : "Up to 2000 characters.";
}
/** The tiers that count on this date: season lines for the date when there are any, else the lines with no season. Empty = today's two prices. */
export function paddleTiersFor(raw: unknown, date: string): PaddleTier[] {
  const all = parsePaddleTiers(raw);
  const season = all.filter((t) => t.start && t.start <= date && date <= t.end);
  return season.length ? season : all.filter((t) => !t.start);
}
/** The price of boat number `n` (1 = the first) by the tiers, or null when no tier covers it. */
export const paddleTierPrice = (tiers: PaddleTier[], n: number) => tiers.find((t) => n >= t.from && n <= t.to)?.cents ?? null;
/**
 * The boats of a booking by the tier table, in the order added: per product, its boats at each price (one entry per
 * price). A boat no tier covers keeps `fallback` (its catalog price).
 */
export function paddleTableSplit(ls: { productId: number; qty: number }[], tiers: PaddleTier[], fallback: (productId: number) => number): Map<number, { qty: number; cents: number }[]> {
  const out = new Map<number, { qty: number; cents: number }[]>();
  let n = 0;
  for (const l of ls) {
    const list = out.get(l.productId) ?? [];
    for (let i = 0; i < l.qty; i++) {
      n++;
      const cents = paddleTierPrice(tiers, n) ?? fallback(l.productId);
      const last = list.find((x) => x.cents === cents);
      if (last) last.qty++;
      else list.push({ qty: 1, cents });
    }
    out.set(l.productId, list);
  }
  return out;
}

// ---------- Y12 ----------
/** Times an ocean balls line is charged beyond its first day on a booking of `times` days (today: times minus one). */
export function oceanExtraTimes(times: number, s: Record<string, unknown> | null | undefined): number {
  const mode = yChoice("oceanSecondDay", s);
  if (mode === "oneDay") return 0;
  if (mode === "fullPrice") return Math.max(Math.ceil(times - 1), 0);
  return times - 1;
}

// ---------- Y14 and Y17: times by category or item type ----------
/** "Paddle Boats = 1.5" lines: a lower-case name to its times (1 to 3). */
export function parseTimesMap(raw: unknown): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines(raw)) {
    const m = /^(.+?)\s*=\s*(\d+(?:\.\d+)?)$/.exec(l);
    const n = m ? Number(m[2]) : NaN;
    if (m && n >= 1 && n <= 3) out.set(normName(m[1]), n);
  }
  return out;
}
export function timesMapProblem(v: string): string | null {
  for (const l of lines(v)) {
    const m = /^(.+?)\s*=\s*(\d+(?:\.\d+)?)$/.exec(l);
    if (!m || !(Number(m[2]) >= 1 && Number(m[2]) <= 3)) return `Each line is a name, then =, then the times from 1 to 3 (for example Ocean Balls = 1). Not understood: ${l}`;
  }
  return v.length <= 2000 ? null : "Up to 2000 characters.";
}
const normName = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Plain names the Owner may write for an item type (the type codes work too). */
const TYPE_NAMES: Record<string, string> = {
  lasertag: "laser_tag", laser: "laser_tag", lasertagaddons: "laser_addons", laseraddons: "laser_addons", laseraddon: "laser_addons", addonpacks: "laser_addons",
  paddleboats: "paddle_boat", paddleboat: "paddle_boat", oceanballs: "ocean_balls", jumpingballoons: "jumping_balloon", jumpingballoon: "jumping_balloon",
  bouncehouses: "jumping_balloon", bouncehouse: "jumping_balloon", other: "other",
};
/** The times for an item type from the "type = times" list; undefined = not listed. */
export function timesForType(map: Map<string, number>, kind: string): number | undefined {
  for (const [k, v] of map) if ((TYPE_NAMES[k] ?? k) === normName(kind) || TYPE_NAMES[k] === kind) return v;
  return undefined;
}

// ---------- Y15 ----------
/** The Owner's Friday plus Mutze Shabbos dates (Fridays, YYYY-MM-DD); empty = today's rule. */
export function friMutzeDateList(s: Record<string, unknown> | null | undefined): string[] {
  return String(s?.friMutzeDates ?? "").split(/[\s,;]+/).map((d) => d.trim()).filter(realDate);
}
export function datesProblem(v: string): string | null {
  const bad = v.split(/[\s,;]+/).map((d) => d.trim()).filter((d) => d && !realDate(d));
  return bad.length ? `Dates as 2027-01-22, separated by commas or lines. Not a date: ${bad[0]}` : v.length <= 2000 ? null : "Up to 2000 characters.";
}

// ---------- Y19 ----------
/** "Paddle Boats = 2000" lines: a category name (lower case, letters and digits only) to a price in cents. */
export function parseCentsMap(raw: unknown): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines(raw)) {
    const m = /^(.+?)\s*=\s*(\d{1,7})$/.exec(l);
    if (m) out.set(normName(m[1]), Number(m[2]));
  }
  return out;
}
export function centsMapProblem(v: string): string | null {
  for (const l of lines(v)) if (!/^(.+?)\s*=\s*(\d{1,7})$/.test(l)) return `Each line is a category name, then =, then the price in cents (for example Paddle Boats = 2000). Not understood: ${l}`;
  return v.length <= 2000 ? null : "Up to 2000 characters.";
}
/** A category's entry in a name map (Y14 and Y19), matched without capitals, spaces or signs. */
export const byCategoryName = <T>(map: Map<string, T>, category: string | null | undefined) => map.get(normName(category ?? ""));
/**
 * Setup's price with the per-category list (Y19): each item of a listed category at its own price; the other items by
 * the usual first plus additional rule (`usual(n)`). Null when the list is blank or lists none of these items (today).
 */
export function setupByCategory(items: { category: string | null; qty: number }[], s: Record<string, unknown>, usual: (n: number) => number): number | null {
  const map = parseCentsMap(s.setupPriceByCategory);
  if (!map.size) return null;
  let listed = 0;
  let hit = false;
  let rest = 0;
  for (const i of items) {
    const c = byCategoryName(map, i.category);
    if (c === undefined) rest += i.qty;
    else {
      hit = true;
      listed += c * i.qty;
    }
  }
  if (!hit) return null;
  return listed + (rest > 0 ? usual(rest) : 0);
}
/** The temporary Setup first-item price while its end date has not passed; null = off (today). */
export function setupTempPrice(s: Record<string, unknown>, today: string): number | null {
  const c = String(s.setupTempCents ?? "").trim();
  const until = String(s.setupTempUntil ?? "").trim();
  if (!/^\d{1,7}$/.test(c) || !realDate(until) || today > until) return null;
  return Number(c);
}

// ---------- Y20 ----------
/** The sales tax rate in force on `date`: the new rate from its date on, else today's rate. */
export function salesTaxOn(s: { salesTaxPercent?: unknown; salesTaxNewPercent?: unknown; salesTaxNewFrom?: unknown }, date: string): string {
  const now = String(s.salesTaxPercent ?? "");
  const next = String(s.salesTaxNewPercent ?? "").trim();
  const from = String(s.salesTaxNewFrom ?? "").trim();
  if (!next || !realDate(from) || !/^\d{1,2}(\.\d{1,4})?$/.test(next) || date.slice(0, 10) < from) return now;
  return next;
}
/** The settings with the rate in force on that date (nothing changes while the new rate is blank). */
export function withTaxOn<T extends Record<string, unknown>>(s: T, date: string): T {
  const r = salesTaxOn(s, date);
  return r === String(s.salesTaxPercent ?? "") ? s : { ...s, salesTaxPercent: r };
}
/** The part of the delivery charge that is taxed: all of it (today), or none with the Owner's switch. */
export const taxedDelivery = (feeCents: number, s: Record<string, unknown> | null | undefined) => (yOn(s?.deliveryTaxFree) ? 0 : feeCents);

// ---------- Books B4: catalog items with no sales tax ----------
/** The Owner's list of untaxed catalog items: product numbers or exact names, one per line. Blank = every item taxed (today). */
export function parseUntaxed(raw: unknown): { ids: Set<number>; names: Set<string> } {
  const ids = new Set<number>();
  const names = new Set<string>();
  for (const l of lines(raw)) {
    if (/^\d{1,9}$/.test(l)) ids.add(Number(l));
    else names.add(l.toLowerCase().replace(/\s+/g, " "));
  }
  return { ids, names };
}
export const untaxedProblem = (v: string): string | null => (v.length <= 5000 ? null : "Up to 5000 characters.");
/** The untaxed part of these lines (qty times the line price), never more than `capCents` (the rentals after offers). */
export function untaxedCents(ls: { productId: number; name: string; qty: number; unitPriceCents: number }[], s: Record<string, unknown> | null | undefined, capCents: number): number {
  const u = parseUntaxed(s?.untaxedItems);
  if (!u.ids.size && !u.names.size) return 0;
  const sum = ls.filter((l) => u.ids.has(l.productId) || u.names.has(l.name.trim().toLowerCase().replace(/\s+/g, " "))).reduce((t, l) => t + l.qty * l.unitPriceCents, 0);
  return Math.max(0, Math.min(sum, capCents));
}

export const Y_TEXT_RULES ={ phoneCentsProblem, paddleTiersProblem, timesMapProblem, datesProblem };
export const isRealDate = realDate;

import { inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import type { CategoryKind } from "@/lib/item-types";

/**
 * Delivery pricing (Abraham, Nov 27, 2026, 10:13-10:30 AM ET). It replaces the Nov 27 1:10 AM rule ("zone price for the
 * first item + $5 per extra item"), the Kiryas Joel / nearby towns / rest of Orange County split for delivery, and the
 * 4th Sunday double delivery. ONE flat delivery charge per booking (all its days), the same price every day of the week:
 *
 * - Bounce houses (jumping balloons): Kiryas Joel $10, outside Kiryas Joel $15, however many.
 * - Laser tag: Kiryas Joel $15, outside $20, however many sets. A booking with laser tag and other items pays the laser
 *   tag price as its flat charge.
 * - Ocean balls: no delivery charge (an ocean balls only booking pays $0).
 * - Paddle boats: the first boat Kiryas Joel $10, outside $15 (or the booking's flat charge when other items are on it),
 *   plus $5 for each extra paddle boat (3 boats in KJ = $10 + $5 + $5 = $20; 2 boats with laser in KJ = $15 + $5 = $20).
 * - Owner setting "Add $5 for each extra item" (default off): each item after the first adds that amount (ocean balls
 *   never count, and an extra paddle boat uses the extra-boat amount, never both).
 *
 * The house's zone on the delivery map still decides where we deliver: inside the KJ line is "Kiryas Joel", every other
 * zone is "outside Kiryas Joel"; outside every zone there is no delivery price (as before). The free delivery promo
 * (Owner switch, by delivery date) still makes delivery free when it is on. Every price is in Admin > Delivery settings.
 */

// "other": Other catalog items at their own delivery price (pricing audit PA-20, only with the Owner's "own" choice)
export type DeliveryKind = "bounce" | "laser" | "paddle" | "ocean" | "other" | "free";
/** free: Other items with "no delivery charge" (PA-20); they add nothing, like ocean balls, but are not ocean balls (P14) */
export type KindCounts = Record<Exclude<DeliveryKind, "other" | "free">, number> & { other?: number; free?: number };
export type FlatLine = { productId: number; qty: number; day?: string | number };
export type FlatPrices = Record<string, unknown>;

export const FLAT_DEFAULTS = {
  deliveryBounceKjCents: "1000",
  deliveryBounceOutCents: "1500",
  deliveryLaserKjCents: "1500",
  deliveryLaserOutCents: "2000",
  deliveryPaddleKjCents: "1000",
  deliveryPaddleOutCents: "1500",
  deliveryExtraBoatOn: true,
  deliveryExtraBoatCents: "500",
  deliveryExtraItemOn: false,
  deliveryExtraItemCents: "500",
} as const;

const cents = (v: unknown, fallback: string) => {
  const n = Number(v ?? fallback);
  return Number.isInteger(n) && n >= 0 ? n : Number(fallback);
};
const zoneFee = (v: unknown, fallback: string) => cents(v, fallback);
const on = (v: unknown, fallback: boolean) => (v === undefined || v === null || v === "" ? fallback : v === true || v === "true" || v === "on" || v === 1 || v === "1");

/** The Admin prices, in cents (defaults = Abraham's prices). */
export function flatPrices(s: FlatPrices) {
  return {
    bounce: { kj: cents(s.deliveryBounceKjCents, FLAT_DEFAULTS.deliveryBounceKjCents), out: cents(s.deliveryBounceOutCents, FLAT_DEFAULTS.deliveryBounceOutCents) },
    laser: { kj: cents(s.deliveryLaserKjCents, FLAT_DEFAULTS.deliveryLaserKjCents), out: cents(s.deliveryLaserOutCents, FLAT_DEFAULTS.deliveryLaserOutCents) },
    paddle: { kj: cents(s.deliveryPaddleKjCents, FLAT_DEFAULTS.deliveryPaddleKjCents), out: cents(s.deliveryPaddleOutCents, FLAT_DEFAULTS.deliveryPaddleOutCents) },
    extraBoat: on(s.deliveryExtraBoatOn, FLAT_DEFAULTS.deliveryExtraBoatOn) ? cents(s.deliveryExtraBoatCents, FLAT_DEFAULTS.deliveryExtraBoatCents) : 0,
    extraItem: on(s.deliveryExtraItemOn, FLAT_DEFAULTS.deliveryExtraItemOn) ? cents(s.deliveryExtraItemCents, FLAT_DEFAULTS.deliveryExtraItemCents) : 0,
    // PA-20: Other catalog items' own price (used only with the "own" choice)
    other: { kj: cents(s.deliveryOtherKjCents, "1000"), out: cents(s.deliveryOtherOutCents, "1500") },
  };
}

/** What a category is for delivery (Catalog > Item types, else the category name). "Other" items price as bounce houses. */
export function deliveryKindOf(kind: CategoryKind, other: "bounce" | "own" | "none" = "bounce"): DeliveryKind {
  if (kind === "laser_tag" || kind === "laser_addons") return "laser";
  if (kind === "paddle_boat") return "paddle";
  if (kind === "ocean_balls") return "ocean";
  // Pricing audit PA-20: "Other" items at the bounce house price (today), their own price, or no delivery charge
  if (kind === "other" && other === "own") return "other";
  if (kind === "other" && other === "none") return "free";
  return "bounce";
}

/**
 * How many of each kind a booking delivers. Per item, its largest quantity on any day of the booking (the same item on
 * several days is delivered once); lines of the same item on the same day are added up first (laser sets are one line
 * per set). The same counting as before (deep check 06:00 M15).
 */
export function countByKind(lines: FlatLine[], kindOf: Map<number, DeliveryKind>): KindCounts {
  const perDay = new Map<string, number>();
  for (const l of lines) if (l.qty > 0) perDay.set(`${l.day ?? ""}|${l.productId}`, (perDay.get(`${l.day ?? ""}|${l.productId}`) ?? 0) + l.qty);
  const most = new Map<number, number>();
  for (const [k, q] of perDay) {
    const pid = Number(k.split("|")[1]);
    most.set(pid, Math.max(most.get(pid) ?? 0, q));
  }
  const out: KindCounts = { bounce: 0, laser: 0, paddle: 0, ocean: 0 };
  for (const [pid, q] of most) {
    const k = kindOf.get(pid) ?? "bounce";
    out[k] = (out[k] ?? 0) + q;
  }
  return out;
}

export type FlatDelivery = {
  /** The whole delivery charge of the booking */
  cents: number;
  /** The flat part (the laser, bounce house or first paddle boat price) */
  baseCents: number;
  /** How many items add an extra amount, and that amount (the spoken "for each additional item" part) */
  extras: number;
  extraCents: number;
  /** PA-21: the part of `cents` that is the "each extra item" amount */
  itemExtrasCents?: number;
};

/** The booking's delivery charge from its counts and the zone (inKj = inside the Kiryas Joel line). */
export function flatDelivery(count: KindCounts, inKj: boolean, s: FlatPrices): FlatDelivery {
  // WF-31 (Main's plan, Dec 3, 2026), Off to start: one two-zone fee for every booking, the Kiryas Joel or Nearby Towns
  // delivery price (deliveryFeeKjCents / deliveryFeeAreaCents), whatever items are on it. Off = the item rules below.
  if (on(s.deliveryTwoZoneOnly, false)) {
    // open question for Abraham (Dec 3, 2026), built as a choice: an ocean balls only booking stays free (Off = zone fee)
    const oceanOnly = count.ocean + (count.free ?? 0) > 0 && count.bounce + count.laser + count.paddle + (count.other ?? 0) === 0;
    // Phone audit (Dec 4, 2026): a booking of only items set to no delivery charge pays nothing
    if (count.ocean + count.bounce + count.laser + count.paddle + (count.other ?? 0) === 0) return { cents: 0, baseCents: 0, extras: 0, extraCents: 0, itemExtrasCents: 0 };
    if (oceanOnly && on(s.deliveryTwoZoneOceanFree, false)) return { cents: 0, baseCents: 0, extras: 0, extraCents: 0, itemExtrasCents: 0 };
    const fee = inKj ? zoneFee(s.deliveryFeeKjCents, "1000") : zoneFee(s.deliveryFeeAreaCents, "1500");
    return { cents: fee, baseCents: fee, extras: 0, extraCents: 0, itemExtrasCents: 0 };
  }
  const p = flatPrices(s);
  const z = (x: { kj: number; out: number }) => (inKj ? x.kj : x.out);
  const other = count.other ?? 0; // PA-20: Other items at their own price (0 unless the Owner picked "own")
  // PA-21: "laserAsOne" counts all the laser tag of a booking as one item for the extra item amount ("each" = today)
  const laserItems = String(s.deliveryLaserPackExtra ?? "each") === "laserAsOne" ? Math.min(1, count.laser) : count.laser;
  const others = count.bounce + laserItems + other; // items that are neither paddle boats nor ocean balls
  const base = count.laser > 0 ? z(p.laser) : count.bounce > 0 ? z(p.bounce) : other > 0 ? z(p.other) : count.paddle > 0 ? z(p.paddle) : 0;
  // P14 (Abraham, Dec 3, 2026, 9:27-9:29 PM; Admin "deliveryOceanAloneAsBalloon", on): ocean balls only pay the jumping
  // balloon delivery charge, one per booking; off: free, as before. An Other item set to no delivery charge does not
  // change that (phone audit, Dec 4, 2026: it used to make the ocean balls free)
  if (base === 0 && count.ocean > 0 && count.laser + count.bounce + count.paddle + other === 0 && on(s.deliveryOceanAloneAsBalloon, true)) return { cents: z(p.bounce), baseCents: z(p.bounce), extras: 0, extraCents: 0, itemExtrasCents: 0 };
  if (base === 0 && count.laser + count.bounce + count.paddle + other === 0) return { cents: 0, baseCents: 0, extras: 0, extraCents: 0 }; // ocean balls only
  // extra paddle boats: every boat after the first, the extra-boat amount (Abraham's examples)
  const boatExtras = Math.max(0, count.paddle - 1);
  // "each extra item" (Owner setting, default off): every other item after the first item of the booking; the first
  // paddle boat counts as such an item when other items come first; extra paddle boats are already counted above
  const itemExtras = p.extraItem > 0 ? Math.max(0, others - 1) + (count.paddle > 0 && others > 0 ? 1 : 0) : 0;
  const cents = base + boatExtras * p.extraBoat + itemExtras * p.extraItem;
  const extras = (p.extraBoat > 0 ? boatExtras : 0) + itemExtras;
  // the spoken "for each additional item" amount: the extra-boat amount when there are extra boats, else the item amount
  const extraCents = boatExtras > 0 && p.extraBoat > 0 ? p.extraBoat : p.extraItem;
  return { cents, baseCents: base, extras, extraCents, itemExtrasCents: itemExtras * p.extraItem };
}

type Exec = Pick<typeof db, "select" | "execute">;

/** Each product's delivery kind (Catalog > Item types when the Owner set them, else the category name). */
export async function deliveryKinds(productIds: number[], exec: Exec = db): Promise<Map<number, DeliveryKind>> {
  const ids = [...new Set(productIds.filter((n) => Number.isInteger(n) && n > 0))];
  const out = new Map<number, DeliveryKind>();
  if (!ids.length) return out;
  const { parseItemTypes, categoryKind } = await import("@/lib/item-types");
  const raw = ((await exec.execute(sql`SELECT value FROM app_settings WHERE key = 'itemTypes' LIMIT 1`)).rows[0] as { value?: unknown } | undefined)?.value;
  const types = parseItemTypes(raw);
  // PA-20: the Owner's choice for Other items ("bounce" = today)
  const { paChoice } = await import("@/lib/pa-options");
  const otherRaw = ((await exec.execute(sql`SELECT value FROM app_settings WHERE key = 'deliveryOtherPrice' LIMIT 1`)).rows[0] as { value?: unknown } | undefined)?.value;
  const other = paChoice("deliveryOtherPrice", { deliveryOtherPrice: otherRaw });
  const rows = await exec
    .select({ id: schema.products.id, catId: schema.categories.id, cat: schema.categories.name })
    .from(schema.products)
    .leftJoin(schema.categories, sql`${schema.categories.id} = ${schema.products.categoryId}`)
    .where(inArray(schema.products.id, ids));
  for (const r of rows) out.set(r.id, deliveryKindOf(categoryKind({ id: Number(r.catId ?? 0), name: r.cat ?? "" }, types), other));
  return out;
}

/**
 * The booking's delivery charge for these item lines and this zone. The free delivery promo (by delivery date) makes
 * delivery free in the zones it covers, as before.
 */
export async function bookingFlatDelivery(lines: FlatLine[], zoneKind: "local" | "area" | "outside", s: FlatPrices, deliveryDate?: string | Date, exec: Exec = db): Promise<FlatDelivery> {
  const { deliveryPromoActive } = await import("@/lib/delivery-areas");
  const { promoCents } = await import("@/lib/fees-tax");
  const kinds = await deliveryKinds(lines.map((l) => l.productId), exec);
  const count = countByKind(lines, kinds);
  // An order with no item lines (staff custom-amount orders, older orders) is delivered like one bounce house, as before
  if (!lines.some((l) => l.qty > 0)) count.bounce = 1;
  const f = flatDelivery(count, zoneKind === "local", s);
  // New plan WF-6-8: free delivery once the rentals reach the Owner's amount (switch, Off = as today)
  {
    const { freeDeliveryOver, rentalsCents } = await import("@/lib/order-thresholds");
    const over = freeDeliveryOver(s as Record<string, unknown>);
    if (over !== null && f.cents > 0 && (await rentalsCents(lines, exec as never)) >= over) return { cents: 0, baseCents: 0, extras: 0, extraCents: 0 };
  }
  // Pricing audit PA-19: the Owner may stop the promo in Chanukah and Chol Hamoed weeks ("allowed" = today)
  const { holidayStopsDeliveryPromo } = await import("@/lib/pa-options");
  const { holidayWeek } = await import("@/lib/holiday-rentals");
  const when = deliveryDate ?? new Date();
  const iso = typeof when === "string" ? when.slice(0, 10) : when.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const promo = deliveryPromoActive(s as never, when) && !holidayStopsDeliveryPromo(holidayWeek(iso), s as Record<string, unknown>);
  // item 51: the Owner's promo price per zone (only a $0 promo price changes the per-item charge, as before)
  if (f.cents > 0 && promo && promoCents(zoneKind, s as never) === 0) return { cents: 0, baseCents: 0, extras: 0, extraCents: 0 };
  // PA-21: the promo waives the "each extra item" amount (Owner switch, off = today)
  if (promo && on(s.deliveryPromoWaivesExtraItem, false) && (f.itemExtrasCents ?? 0) > 0) return { ...f, cents: f.cents - (f.itemExtrasCents ?? 0), itemExtrasCents: 0 };
  return f;
}

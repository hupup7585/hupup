import { sql } from "drizzle-orm";
import { OCEAN_SECOND_DAY_LIVE } from "@/lib/second-day";
import { db } from "@/lib/db";
import { addDays } from "@/lib/dates";

/**
 * Offers (Abraham, Nov 17, 2026). Each is an Owner on/off switch, off until he turns it on; they never combine (the
 * one that saves the customer the most applies). They cover jumping balloons, laser tag and paddle boats.
 *
 *  (Laser tag's every third set half price is its own switch, in the item prices: laserAddonPrices in orders.ts.)
 *  - Thursday to Sunday: one booking, delivered Thursday and picked up Monday, priced at 1.5 times the rental.
 *  - 4th Sunday free: 3 Sundays in a row booked, the 4th Sunday's rental is free (the cheapest item when the Sundays
 *    had different items). A Thursday to Sunday booking does not count as one of the Sundays. Delivery still has a
 *    minimum: $20 in Kiryas Joel, $30 in the nearby towns, $40 anywhere else in Orange County.
 */
export type OfferSettings = { offerThuSunOn?: boolean | string; offerFourthSundayOn?: boolean | string; offersStacking?: string; discountCombine?: unknown };
const on = (v: unknown) => v === true || v === "true";

/** The three switches, read inside the same database transaction as the booking (all off when never set). */
export async function offerSwitches(exec: Exec): Promise<OfferSettings> {
  const r = await exec.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('offerThuSunOn', 'offerFourthSundayOn', 'holidayNoPromos', 'holidayPerDayChanukah', 'holidayPerDayCholHamoed', 'holidayFridayMutzeDays', 'offersStacking', 'mutzePriceChanukah', 'mutzePriceCholHamoed', 'mutzePriceRegular', 'discountCombine')`);
  const out: Record<string, unknown> = {};
  for (const x of r.rows as { key: string; value: unknown }[]) out[x.key] = x.value;
  return out as OfferSettings;
}

/** Delivery on a free 4th Sunday (Abraham, Nov 17, 2026). */
export const OFFER_NOTES = { thuSun: "Thursday to Sunday: 1.5 times the rental", fourthSunday: "4th Sunday free", friMutze: "Friday and Mutze Shabbos: one and a half days" } as const;
/** Deep check 06:00 A36 (written "Shabbos", Abraham, Nov 30, 12:42 AM): orders saved before the change carry the old
 * spelling, and still count as Friday plus Mutze Shabbos. */
export const FRI_MUTZE_OLD_NOTE = "Friday and Mutze Shabbes: one and a half days";
export const isFriMutzeNote = (note: string | null | undefined) => note === OFFER_NOTES.friMutze || note === FRI_MUTZE_OLD_NOTE;

/** Is the free 4th Sunday part of this offer note (alone, or added to a customer discount: "... + 4th Sunday free")? */
export const hasFourthSunday = (note: string | null | undefined) => Boolean(note && note.split(" + ").includes(OFFER_NOTES.fourthSunday));

const RENTAL = /balloon|bounce|jump|inflatable|laser|paddle|boat/i;
const ADDONS = /^laser tag add-ons$/i;

type Exec = { execute: typeof db.execute };
/** `kind`: the category's type from Catalog > Item types (else worked out from its name), when known. */
type Line = { id: number; productId: number; qty: number; unitPriceCents: number; category: string; name?: string; kind?: import("@/lib/item-types").CategoryKind };
async function lines(exec: Exec, orderId: number): Promise<Line[]> {
  const r = await exec.execute(sql`
    SELECT oi.id, oi.product_id, oi.qty, oi.unit_price_cents, COALESCE(c.name, '') AS category, c.id AS category_id, p.name
    FROM order_items oi JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id
    WHERE oi.order_id = ${orderId} ORDER BY oi.id`);
  // Deep check Nov 30 03:00 Z18: the Owner's Catalog > Item types decide what a rental is (as delivery pricing and laser
  // stock do); a category not set is worked out from its name as before
  const { parseItemTypes, categoryKind } = await import("@/lib/item-types");
  const raw = ((await exec.execute(sql`SELECT value FROM app_settings WHERE key = 'itemTypes' LIMIT 1`)).rows[0] as { value?: unknown } | undefined)?.value;
  const types = parseItemTypes(raw);
  const typed = (catId: unknown, name: string) => (catId != null && types.categories[String(catId)] ? categoryKind({ id: Number(catId), name }, types) : undefined);
  return (r.rows as { id: number; product_id: number; qty: number; unit_price_cents: number; category: string; category_id: number | null; name: string }[]).map((x) => ({ id: Number(x.id), productId: Number(x.product_id), qty: Number(x.qty), unitPriceCents: Number(x.unit_price_cents), category: String(x.category), name: String(x.name ?? ""), kind: typed(x.category_id, String(x.category)) }));
}

const RENTAL_KINDS = new Set(["jumping_balloon", "laser_tag", "laser_addons", "paddle_boat"]);
/** Rental items the offers cover (not ocean balls or other extras; the laser tag add-on packs count as laser tag). */
const isRental = (l: Line) => (l.kind ? RENTAL_KINDS.has(l.kind) : (RENTAL.test(l.category) || ADDONS.test(l.category)) && !/ocean/i.test(l.category));
const isOcean = (l: Line) => (l.kind ? l.kind === "ocean_balls" : /ocean/i.test(l.category));

/**
 * The second day at 50% off (Abraham, Nov 29, 2026, 12:51 AM ET): "In general, the Ocean Balls stay for both days too.
 * On the second day, they are also 50% off." On a one-and-a-half-day booking the ocean balls are charged half their
 * one-day price for the second day, the same as the rentals. Each line is worked out on its own (half of qty x price,
 * rounded to the cent), so the receipt's second-day lines add up to the extra exactly.
 */
// Held until decision 29 is approved (second-day.ts OCEAN_SECOND_DAY_LIVE): until then only the rentals
export const isHalfDayLine = (l: Line, ocean = OCEAN_SECOND_DAY_LIVE) => isRental(l) || (ocean && isOcean(l));
export const halfOf = (ls: Line[], ocean = OCEAN_SECOND_DAY_LIVE) => ls.filter((l) => isHalfDayLine(l, ocean)).reduce((t, l) => t + Math.round((l.qty * l.unitPriceCents) / 2), 0);

/** Q26: every line's own day price times the extra days (each line rounded on its own, so the receipt's lines add up). */
export const extraDays = (ls: Line[], days: number) => ls.reduce((t, l) => t + Math.round(l.qty * l.unitPriceCents * (days - 1)), 0);

const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0 Sunday ... 4 Thursday

export const isThuSun = (o: { eventDate: string; pickupDate: string }) => weekday(o.eventDate) === 4 && o.pickupDate === addDays(o.eventDate, 4);

/** Thursday to Sunday: 1.5 times the rental, so the extra is half the rental items (a negative discount). */
export function thuSunAdjustment(ls: Line[], ocean = OCEAN_SECOND_DAY_LIVE): number {
  return -halfOf(ls, ocean); // the rentals (and the ocean balls once decision 29 is approved)
}

/**
 * 4th Sunday free: this booking is on a Sunday, and the same customer has bookings (not cancelled, not Thursday to
 * Sunday) on each of the 3 Sundays right before it. The free amount is the cheapest rental item across the 4 Sundays,
 * never more than this booking's rentals. A Sunday that was itself the free one does not count toward the next 3.
 * Returns 0 when it doesn't apply.
 */
export async function fourthSundayDiscount(exec: Exec, o: { id: number; customerId: number | null; eventDate: string }, ls: Line[]): Promise<number> {
  if (!o.customerId || weekday(o.eventDate) !== 0) return 0;
  const prior = [21, 14, 7].map((n) => addDays(o.eventDate, -n));
  const r = await exec.execute(sql`
    SELECT o.id, o.event_date::text AS event_date, o.pickup_date::text AS pickup_date, o.offer_note
    FROM orders o
    WHERE o.customer_id = ${o.customerId} AND o.id <> ${o.id} AND o.status IN ('CONFIRMED', 'DELIVERED', 'PICKED_UP')
      AND o.event_date IN (${sql.join(prior.map((d) => sql`${d}::date`), sql`, `)})`);
  // Deep check M16 (Nov 27, 2026): only booked and paid Sundays count, never ones still waiting for payment
  const rows = r.rows as { id: number; event_date: string; pickup_date: string; offer_note: string | null }[];
  // Extra check K1 (Nov 27, 2026): the free Sunday starts a new count of 3, so only every 4th Sunday is free (the 8th,
  // the 12th, ...), never every Sunday after the third
  if (rows.some((x) => hasFourthSunday(x.offer_note))) return 0;
  const byDay = new Map<string, number>();
  for (const x of rows) if (!isThuSun({ eventDate: x.event_date, pickupDate: x.pickup_date })) byDay.set(x.event_date, Number(x.id));
  if (!prior.every((d) => byDay.has(d))) return 0;
  let cheapest = Infinity;
  for (const id of byDay.values()) for (const l of (await lines(exec, id)).filter(isRental)) cheapest = Math.min(cheapest, l.unitPriceCents);
  const mine = ls.filter(isRental);
  for (const l of mine) cheapest = Math.min(cheapest, l.unitPriceCents);
  const myRentals = mine.reduce((t, l) => t + l.qty * l.unitPriceCents, 0);
  return Number.isFinite(cheapest) ? Math.min(cheapest, myRentals) : 0;
}

/** The one offer for this booking (the biggest saving), or none. Positive = money off; negative = Thursday to Sunday extra. */
export async function bestOffer(exec: Exec, orderId: number, s: OfferSettings): Promise<{ discountCents: number; note: string | null }> {
  const c = await bestOfferChoice(exec, orderId, s);
  return { discountCents: c.discountCents, note: c.note };
}

/** bestOffer with what was applied and left out (the combine rules). */
export async function bestOfferChoice(exec: Exec, orderId: number, s: OfferSettings): Promise<OfferChoice> {
  const r = await exec.execute(sql`SELECT id, customer_id, event_date::text AS event_date, pickup_date::text AS pickup_date, span_days, offer_note FROM orders WHERE id = ${orderId}`);
  const o = r.rows[0] as { id: number; customer_id: number | null; event_date: string; pickup_date: string; span_days: number | null; offer_note: string | null } | undefined;
  if (!o) return { discountCents: 0, note: null, applied: [], leftOut: [] };
  const { discountForOrder } = await import("@/lib/customer-discounts");
  const { todayISO } = await import("@/lib/dates");
  return offerChoice(
    exec,
    { id: Number(o.id), customerId: o.customer_id ? Number(o.customer_id) : null, eventDate: o.event_date, pickupDate: o.pickup_date, spanDays: Number(o.span_days ?? 0), offerNote: o.offer_note ?? null },
    await lines(exec, orderId),
    s,
    () => discountForOrder(exec as never, Number(o.id), todayISO()),
  );
}

export type OfferLine = Line;
/**
 * The one offer for these lines (Nov 24, 2026: shared by a saved order and the booking screen's live total, so both
 * match to the cent). Positive = money off; negative = an extra (Thursday to Sunday, a longer rental).
 */
export async function bestOfferFor(
  exec: Exec,
  o: { id: number; customerId: number | null; eventDate: string; pickupDate: string; spanDays: number; offerNote?: string | null },
  ls: Line[],
  s: OfferSettings,
  customerDiscount: () => Promise<import("@/lib/customer-discounts").DiscountRow | null>,
): Promise<{ discountCents: number; note: string | null }> {
  const c = await offerChoice(exec, o, ls, s, customerDiscount);
  return { discountCents: c.discountCents, note: c.note };
}

export type OfferChoice = { discountCents: number; note: string | null; applied: DiscountKey[]; leftOut: DiscountKey[] };
type DiscountKey = import("@/lib/discount-combine").DiscountKey;

/**
 * bestOfferFor with what was applied and what was left out by the combine rules (Abraham, Dec 2, 2026, 12:04-12:11 AM,
 * discount-combine.ts): the "Only one discount can be used per order" lines play only when something was left out.
 */
export async function offerChoice(
  exec: Exec,
  o: { id: number; customerId: number | null; eventDate: string; pickupDate: string; spanDays: number; offerNote?: string | null },
  ls: Line[],
  s: OfferSettings,
  customerDiscount: () => Promise<import("@/lib/customer-discounts").DiscountRow | null>,
): Promise<OfferChoice> {
  const plain = (discountCents: number, note: string | null, applied: DiscountKey[] = []): OfferChoice => ({ discountCents, note, applied, leftOut: [] });
  // Chanukah and Chol Hamoed (Abraham, Nov 18, 2026): no promos, discounts or offers those weeks
  const { noPromosOn, isFriMutze, friMutzeDays, chanukahFriSun, thuSunBlocked } = await import("@/lib/holiday-rentals");
  // A14: the whole Thursday to Sunday and the Monday pickup are checked against the full calendar settings
  const thuSunStops = async (thu: string) => {
    // never a second settings read here: this runs inside the booking's transaction (it waited on itself)
    const cal = { ...(await import("@/lib/settings")).SETTING_DEFAULTS, ...Object.fromEntries(Object.entries(s as object).filter(([, v]) => v !== undefined)) } as never;
    const { dayInfo } = await import("@/lib/jewish-calendar");
    return thuSunBlocked(thu, cal, (iso) => dayInfo(iso, cal).closed);
  };
  // Laser tag's every 3rd pack (Q30): already in the line prices; `full` = the lines without it
  const half = await laserHalfSaving(exec, ls);
  const full = half.cents > 0 ? ls.map((l) => ({ ...l, unitPriceCents: half.full.get(l.id) ?? l.unitPriceCents })) : ls;
  const laserKeys: DiscountKey[] = half.cents > 0 ? ["laserPack"] : [];

  // A booking's own price (always applies; a money-off discount joins it only when both may combine)
  let price: { key: DiscountKey; adj: (lines: Line[]) => number; note: string } | null = null;
  // Friday plus Mutze Shabbes (box 149, Abraham, Nov 18, 2026): its own price
  // Deep check Nov 29 14:58 V39-5: a Chanukah Friday to Sunday booked before decision 38 (saved as Friday plus Mutze
  // Shabbes) keeps the price it was booked and paid at; refreshing its total no longer adds half a day more
  const bookedAsFriMutze = isFriMutzeNote(o.offerNote) && chanukahFriSun({ eventDate: o.eventDate, pickupDate: o.pickupDate }, s as never);
  if (bookedAsFriMutze || isFriMutze({ eventDate: o.eventDate, pickupDate: o.pickupDate }, s as never)) {
    const days = friMutzeDays(s as never);
    // Decision 47 (Abraham, Nov 29, 2026, 10:21 PM) and Q26 (Dec 2, 2026, 12:07 AM): every item and add-on (ocean
    // balls and laser sets too) is charged its own day price times the days, no exceptions
    if (days !== 1.5) return plain(-extraDays(ls, days), OFFER_NOTES.friMutze, laserKeys);
    price = { key: "secondDay", adj: (lines) => -extraDays(lines, days), note: OFFER_NOTES.friMutze };
  }
  // Mutze Shabbes price (Abraham, Nov 28, 2026, 10:38 PM): a Shabbes Saturday picked up that Sunday is priced by the
  // Owner's setting for its week (Chanukah, Chol Hamoed or regular weeks). At 100 percent nothing changes.
  if (!price) {
    const { isMutzeAlone, mutzeAdjustment, mutzeRuleFor } = await import("@/lib/mutze-price");
    if (isMutzeAlone(o)) {
      const rule = mutzeRuleFor(o.eventDate, s as never);
      const adj = mutzeAdjustment(ls.filter(isRental), rule);
      if (adj) price = { key: "mutze", adj: (lines) => mutzeAdjustment(lines.filter(isRental), rule)?.discountCents ?? 0, note: adj.note ?? "" };
    }
  }
  // A closed day booked from the day before to the day after (Abraham, Nov 20, 2026): its own price.
  // Decision 38 (Nov 29, 2026): a Chanukah Friday to Sunday is two full days, priced as the other Chanukah closed days
  if (!price) {
    const span = chanukahFriSun({ eventDate: o.eventDate, pickupDate: o.pickupDate }, s as never) ? 2 : o.spanDays;
    // Decision 47 and Q26 (Abraham, Dec 2, 2026, 12:07 AM): every item's own day price times the days the booking was
    // made with (1.5 to start, Admin: closedDayPriceTimes), ocean balls and laser tag included
    const note = `Closed day: ${span === 1.5 ? "one and a half" : span} days`;
    if (span > 1 && span !== 1.5) return plain(-extraDays(ls, span), note, laserKeys);
    if (span === 1.5) price = { key: "secondDay", adj: (lines) => -extraDays(lines, span), note };
  }
  // Q28 (Abraham, Dec 2, 2026, 12:08 AM): a booking already made as Thursday to Sunday keeps its price when the Owner
  // later turns the option off (or a later setting would block it); only new bookings follow the switch
  if (!price && o.offerNote === OFFER_NOTES.thuSun && isThuSun({ eventDate: o.eventDate, pickupDate: o.pickupDate })) price = { key: "thuSun", adj: (lines) => thuSunAdjustment(lines), note: OFFER_NOTES.thuSun };
  // Chanukah and Chol Hamoed: no other discounts; the laser every 3rd pack stays on (Q30 rule 2)
  if (!price && noPromosOn(o.eventDate, s as never)) return plain(0, null, laserKeys);
  // Thursday to Sunday is its own price (1.5 times)
  if (!price && on(s.offerThuSunOn) && isThuSun({ eventDate: o.eventDate, pickupDate: o.pickupDate }) && !(await thuSunStops(o.eventDate))) price = { key: "thuSun", adj: (lines) => thuSunAdjustment(lines), note: OFFER_NOTES.thuSun };

  // The money-off discounts, each worked out on the full catalog prices (Abraham, Nov 26, 2026)
  const { discountCents, discountNote } = await import("@/lib/customer-discounts");
  const cd = await customerDiscount();
  // Extra check K3 / deep check 06:00 M49: the personal discount is off the rental lines only, never extras
  const rentalsFull = full.filter(isRental).reduce((t, l) => t + l.qty * l.unitPriceCents, 0);
  const money: Partial<Record<DiscountKey, { cents: number; note: string }>> = {};
  if (cd) money.personal = { cents: discountCents(cd, full.filter(isRental).reduce((t, l) => t + l.qty * l.unitPriceCents, 0)), note: discountNote(cd) };
  if (on(s.offerFourthSundayOn)) money.fourthSunday = { cents: await fourthSundayDiscount(exec, { id: o.id, customerId: o.customerId, eventDate: o.eventDate }, full), note: OFFER_NOTES.fourthSunday };
  const { parseCombine, bestGroup } = await import("@/lib/discount-combine");
  const cfg = parseCombine((s as { discountCombine?: unknown }).discountCombine, s.offersStacking);
  // the order of the choices decides a tie: the laser price stays (as before), then the personal discount, then the 4th Sunday
  const options: { key: DiscountKey; cents: number }[] = [{ key: "laserPack", cents: half.cents }, { key: "personal", cents: money.personal?.cents ?? 0 }, { key: "fourthSunday", cents: money.fourthSunday?.cents ?? 0 }];
  /** What a group saves against the full prices (never more off the rentals than they cost). */
  const value = (g: DiscountKey[]) => {
    const laser = g.includes("laserPack") ? half.cents : 0;
    const off = Math.min((g.includes("personal") ? money.personal!.cents : 0) + (g.includes("fourthSunday") ? money.fourthSunday!.cents : 0), Math.max(0, rentalsFull - laser));
    return laser + off + (price ? price.adj(g.includes("laserPack") ? ls : full) : 0);
  };
  // the laser pack stays with a booking's own price as before: the phone says it (question for Abraham)
  const best = bestGroup(cfg, options, value, price?.key, ["laserPack"]);
  // the lines keep the laser price, so the result is what the group saves beyond it
  const discount = value(best.keys) - half.cents;
  const notes = [price?.note, ...(["personal", "fourthSunday"] as const).filter((k) => best.keys.includes(k)).map((k) => money[k]!.note)].filter((x): x is string => Boolean(x));
  return { discountCents: discount, note: notes.length ? notes.join(" + ") : null, applied: [...(price ? [price.key] : []), ...best.keys], leftOut: best.leftOut };
}

/** What the laser third-set half price takes off these lines, and each laser line's price without it. */
async function laserHalfSaving(exec: Exec, ls: Line[]): Promise<{ cents: number; full: Map<number, number> }> {
  const laser = ls.filter((l) => /laser/i.test(l.category));
  if (!laser.length) return { cents: 0, full: new Map() };
  const r = await exec.execute(sql`SELECT id, name, price_cents FROM products WHERE id IN (${sql.join(laser.map((l) => sql`${l.productId}`), sql`, `)})`);
  const cat = new Map((r.rows as { id: number; name: string; price_cents: number }[]).map((x) => [Number(x.id), { name: String(x.name), price: Number(x.price_cents) }]));
  const { laserAddonPrices } = await import("@/lib/orders");
  const full = await laserAddonPrices(exec, laser.map((l) => ({ key: l.id, name: cat.get(l.productId)?.name ?? l.name ?? "", cat: l.category, priceCents: cat.get(l.productId)?.price ?? l.unitPriceCents })), false);
  let cents = 0;
  for (const l of laser) {
    const f = full.get(l.id);
    if (f !== undefined && f > l.unitPriceCents) cents += (f - l.unitPriceCents) * l.qty;
  }
  return { cents, full };
}

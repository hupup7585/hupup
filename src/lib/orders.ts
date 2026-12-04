import { and, desc, eq, inArray, lt, notInArray, sql } from "drizzle-orm";
import { balanceDueCents } from "@/lib/balance-due";
import { lockStock } from "@/lib/stock-lock";
import { db, schema } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { checkBookable, lastHeldDay, pickupDateFor } from "@/lib/availability";
import { getSettings } from "@/lib/settings";
import type { Channel, OrderStatus } from "@/lib/db/schema";
import { orderPath } from "@/lib/order-path";
import { paddleTableSplit } from "@/lib/y-options";

const { orders, orderItems, products, customers } = schema;

/** How long a phone cart holds stock if the call-ended webhook never arrives. */
export const PHONE_HOLD_MINUTES = 15;
/** New plan 9A item 11 (Abraham, Dec 2, 2026): the phone cart hold from Admin (15 minutes by default). */
export async function phoneHoldMinutes(): Promise<number> {
  const { getSettings } = await import("@/lib/settings");
  const { timerValues } = await import("@/lib/ivr/timers");
  const st = (await getSettings()) as Record<string, unknown>;
  // P30 (Abraham, Dec 3, 2026, 11:30 PM ET): with the cart hold warnings on, 25 minutes (Admin) after the last key
  return st.cartHoldP30 === true ? timerValues(st).timerCartHoldP30Minutes : timerValues(st).timerCartHoldMinutes;
}
/** P30: the cart hold warnings are on (only a key press renews the hold; released at hang-up). */
export async function cartHoldP30On(): Promise<boolean> {
  const { getSettings } = await import("@/lib/settings");
  return ((await getSettings()) as Record<string, unknown>).cartHoldP30 === true;
}
/** How long a texted payment link holds stock before it's released. */
export const PAYMENT_HOLD_MINUTES = 10; // Abraham, Nov 13, 2026: rentals are held 10 minutes while the caller pays
/** Admin New booking payment link: rentals held 25 minutes (Abraham, Nov 13, 2026; was 60). */
export const POS_LINK_HOLD_MINUTES = 25;

import { orderNumber } from "@/lib/order-number";
export { orderNumber };

export function minutesFromNow(m: number): Date {
  return new Date(Date.now() + m * 60_000);
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type ReserveResult =
  | { ok: true; orderId: number }
  | { ok: false; reason: "unavailable"; free: number; /** WF-16: the plain reason when an accessory is short ("No blower free on Dec 11") */ message?: string }
  | { ok: false; reason: "inactive" | "date_mismatch" | "not_found" | "needs_maze" }
  /** WF-4: refused on the preview site (PREVIEW_WRITE_GUARD "on"); a caller that does not check it shows its usual "not booked" line */
  | { ok: false; reason: "not_found"; previewGuard: true };

const previewRefused = async (what: string): Promise<ReserveResult | null> =>
  (await import("@/lib/preview-write-guard")).previewRefuses(what) ? { ok: false, reason: "not_found", previewGuard: true } : null;

/**
 * Atomically add `qty` of a product to an order (creating the order if needed).
 * Locks the product row so two simultaneous callers can never both get the last unit.
 */
/** An additional gun pack (the hidden "Laser tag add-ons" group). */
/** Catalog > Item types as saved by the Owner (empty = the name rule everywhere). */
async function savedItemTypes(exec: { execute: typeof db.execute }) {
  const { parseItemTypes } = await import("@/lib/item-types");
  const raw = ((await exec.execute(sql`SELECT value FROM app_settings WHERE key = 'itemTypes' LIMIT 1`)).rows[0] as { value?: unknown } | undefined)?.value;
  return parseItemTypes(raw);
}

/**
 * A laser tag add-on pack (only with a maze). Board item (ecstatic-clarke, Nov 29, 2026): Catalog > Item types when the
 * Owner set them, the same rule the phone uses; else the category name, as before.
 */
export async function isLaserAddon(exec: { execute: typeof db.execute }, productId: number): Promise<boolean> {
  const r = await exec.execute(sql`SELECT c.id AS cat_id, c.name AS cat FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ${productId}`);
  const row = r.rows[0] as { cat_id: number; cat: string } | undefined;
  if (!row) return false;
  const { categoryKind } = await import("@/lib/item-types");
  return categoryKind({ id: Number(row.cat_id), name: String(row.cat) }, await savedItemTypes(exec)) === "laser_addons";
}
/**
 * The booking has an inflatable maze: a laser tag item whose role is a maze (Catalog > Item types when set, the same
 * rule as the phone), else as before a laser category item with "maze" in its name.
 */
export async function orderHasMaze(exec: { execute: typeof db.execute }, orderId: number): Promise<boolean> {
  const r = await exec.execute(sql`
    SELECT p.id, p.name, c.id AS cat_id, c.name AS cat FROM order_items oi JOIN products p ON p.id = oi.product_id JOIN categories c ON c.id = p.category_id
    WHERE oi.order_id = ${orderId}`);
  return anyMaze(exec, r.rows as MazeRow[]);
}

type MazeRow = { id: number; name: string; cat_id: number; cat: string };
/** A saved setting's value read inside the transaction (settings rows may be wrapped as {value}); undefined = not saved. */
export async function settingIn(exec: { execute: typeof db.execute }, key: string): Promise<unknown> {
  const row = (await exec.execute(sql`SELECT value FROM app_settings WHERE key = ${key} LIMIT 1`)).rows[0] as { value?: unknown } | undefined;
  const v = row?.value;
  return v && typeof v === "object" && !Array.isArray(v) && "value" in (v as object) ? (v as { value: unknown }).value : v;
}
const settingOn = (v: unknown, fallback: boolean) => (v === undefined || v === null || v === "" ? fallback : v === true || v === "true" || v === "on");
async function anyMaze(exec: { execute: typeof db.execute }, rows: MazeRow[]): Promise<boolean> {
  const { categoryKind, laserRole, isMazeRole } = await import("@/lib/item-types");
  const types = await savedItemTypes(exec);
  // Maze alone (Abraham, Dec 3, 2026, 9:25 PM; Admin "mazeOnlyNoPacks", on): a maze with no guns (named "... maze
  // only", no pack size in Admin) is not a maze with guns, so the extra packs at $75 / $50 stay only with a maze and guns
  const aloneOff = settingOn(await settingIn(exec, "mazeOnlyNoPacks"), true);
  const packs = aloneOff ? await laserPackSizesIn(exec) : {};
  return rows.some((x) => {
    const kind = categoryKind({ id: Number(x.cat_id), name: String(x.cat) }, types);
    const role = laserRole({ id: Number(x.id), name: String(x.name) }, kind, types);
    if (aloneOff && !packs[String(x.id)] && /maze/i.test(String(x.name)) && /\bonly\b/i.test(String(x.name)) && !/gun/i.test(String(x.name))) return false;
    return kind === "laser_tag" && isMazeRole(role);
  });
}
async function laserPackSizesIn(exec: { execute: typeof db.execute }): Promise<Record<string, number>> {
  if (!settingOn(await settingIn(exec, "laserPackSizeOn"), true)) return {};
  try {
    const raw = await settingIn(exec, "laserPackSizes");
    return (typeof raw === "string" ? JSON.parse(raw || "{}") : raw ?? {}) as Record<string, number>;
  } catch {
    return {};
  }
}

/** Ocean balls price when booked alone (Abraham, Dec 3, 2026, 9:25 PM): "balls | dollars" lines, in cents by balls. */
export function oceanAloneMap(text: unknown): Map<number, number> {
  const out = new Map<number, number>();
  for (const line of String(text ?? "").split("\n")) {
    const m = /^\s*(\d+)\s*\|\s*(\d+(?:\.\d{1,2})?)\s*$/.exec(line);
    if (m) out.set(Number(m[1]), Math.round(Number(m[2]) * 100));
  }
  return out;
}

/**
 * Ocean balls with no jumping balloon on the booking (Admin "oceanAlonePriceOn", on): each size at its price when booked
 * alone; with a jumping balloon, the add-on price on the item (Catalog). Every channel prices through here.
 */
async function repriceOceanBalls(tx: Tx | typeof db, orderId: number) {
  const onV = await settingIn(tx, "oceanAlonePriceOn");
  if (!settingOn(onV, true)) return;
  const r = await tx.execute(sql`
    SELECT oi.id, oi.unit_price_cents, p.id AS product_id, p.name, p.price_cents, c.id AS cat_id, c.name AS cat
    FROM order_items oi JOIN products p ON p.id = oi.product_id JOIN categories c ON c.id = p.category_id
    WHERE oi.order_id = ${orderId}`);
  const rows = r.rows as { id: number; unit_price_cents: number; product_id: number; name: string; price_cents: number; cat_id: number; cat: string }[];
  if (!rows.length) return;
  const { categoryKind } = await import("@/lib/item-types");
  const types = await savedItemTypes(tx);
  const kindOf = (x: (typeof rows)[number]) => categoryKind({ id: Number(x.cat_id), name: String(x.cat) }, types);
  const balls = rows.filter((x) => kindOf(x) === "ocean_balls");
  if (!balls.length) return;
  const withBalloon = rows.some((x) => kindOf(x) === "jumping_balloon");
  const textV = await settingIn(tx, "oceanAlonePrices");
  const alone = oceanAloneMap(textV === undefined ? "200 | 20\n500 | 30\n700 | 40" : textV);
  for (const b of balls) {
    const count = [...alone.keys()].find((n) => new RegExp(`\\b${n}\\b`).test(b.name));
    const target = !withBalloon && count !== undefined ? alone.get(count)! : Number(b.price_cents);
    if (target !== Number(b.unit_price_cents)) await tx.execute(sql`UPDATE order_items SET unit_price_cents = ${target} WHERE id = ${b.id}`);
  }
}

/**
 * Admin bug 4 (Dec 1, 2026): New booking's "needs a maze" check uses the same rule as orderHasMaze (the Owner's
 * Catalog > Item types when set, else the name), not the item name alone.
 */
export async function productsHaveMaze(exec: { execute: typeof db.execute }, productIds: number[]): Promise<boolean> {
  const ids = productIds.filter((id) => Number.isInteger(id));
  if (!ids.length) return false;
  const r = await exec.execute(sql`
    SELECT p.id, p.name, c.id AS cat_id, c.name AS cat FROM products p JOIN categories c ON c.id = p.category_id
    WHERE p.id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
  return anyMaze(exec, r.rows as MazeRow[]);
}
/**
 * Abraham, Nov 25, 2026, 15:06: removing the maze no longer drops the extra gun sets. They are guns, and a guns-only
 * booking keeps them at the no-maze price (every 3rd half). Kept as a function so callers stay the same; removes nothing.
 */
export async function dropOrphanPacks(_exec: { execute: typeof db.execute }, _orderId: number): Promise<number> {
  return 0;
}

async function reserveInTx(
  tx: Tx,
  opts: {
    orderId?: number | null;
    productId: number;
    qty: number;
    eventDate: string;
    /** Real pickup day (next open day); computed before the transaction */
    pickupDate?: string;
    channel: Channel;
    status?: OrderStatus;
    holdExpiresAt?: Date | null;
    callSid?: string | null;
    /** The maze rule was already checked for the whole order (createOrderWithItems) */
    mazeChecked?: boolean;
    /** Edit order (deep audit, Dec 1, 2026): an item already on the order, kept at the same quantity or less, even if
     *  it was turned off in Catalog since (a turned-off item is never added) */
    allowInactive?: boolean;
    /** Main proof 4, A259 (overbookingMode, "never" = ignored): the Admin staff role booking, for the sub-rent extra units */
    overbookRole?: string | null;
  },
): Promise<ReserveResult> {
  const pickupDate = opts.pickupDate ?? addDays(opts.eventDate, 1);
  // Items that share one unit (the maze): lock the whole group first, in id order, so two callers can't take it at the
  // same moment (and never lock the group in two different orders)
  // Laser items share their gun packs (Nov 24, 2026): every laser item is locked too, so two callers can never both
  // take the last six-pack. K2 (deep check 06:00 M48): all of it in one statement, in id order, like every other path
  await lockStock(tx, [opts.productId]);
  const locked = await tx.execute(
    sql`SELECT id, quantity, price_cents, active FROM products WHERE id = ${opts.productId} FOR UPDATE`,
  );
  const p = locked.rows[0] as { id: number; quantity: number; price_cents: number; active: boolean } | undefined;
  if (!p) return { ok: false, reason: "not_found" };
  if (!p.active && !opts.allowInactive) return { ok: false, reason: "inactive" };
  // The additional gun packs go only with an inflatable maze on the same booking (Abraham, Nov 24, 2026), never with
  // plain laser guns. createOrderWithItems checks its whole list first, then skips this per item.
  // Item 52 (Abraham, Dec 2, 2026): Catalog's "only with a maze" switch (On = as before)
  if (!opts.mazeChecked && (await isLaserAddon(tx, p.id)) && !(opts.orderId && (await orderHasMaze(tx, opts.orderId))) && (await (await import("@/lib/laser-addon-rules")).addonsNeedMaze(tx))) return { ok: false, reason: "needs_maze" };

  let orderId = opts.orderId ?? null;
  let heldUntil = pickupDate;
  if (orderId) {
    const [o] = await tx.select().from(orders).where(eq(orders.id, orderId));
    if (!o) return { ok: false, reason: "not_found" };
    if (o.eventDate !== opts.eventDate) return { ok: false, reason: "date_mismatch" };
    // Audit H1 (Nov 24, 2026): an item added to an order is out until that order's own pickup day, so it is checked
    // through that day (a rental with a different pickup goes on its own order)
    heldUntil = o.pickupDate;
  }

  // WF-16 (accessoryStockCheck, Off = nothing checked): the accessories this item needs (a blower for every bounce house)
  // must be free on every day it is out; they were locked with the item (lockStock), so two bookings never both take
  // the last one
  const acc = await (await import("@/lib/accessory-stock")).accessoryCheck(tx, p.id, opts.qty, opts.eventDate, lastHeldDay(opts.eventDate, heldUntil), heldUntil);
  if (acc && acc.limit < opts.qty) return { ok: false, reason: "unavailable", free: Math.min(acc.limit, await checkBookable(p.id, p.quantity, opts.eventDate, tx, heldUntil)), ...(acc.message ? { message: acc.message } : {}) };

  // CR-2 (packagesOn, Off = not a package): a package needs its contents free on every day it is out; they were locked
  // with it (lockStock), so two packages sharing the only maze, or a package and the maze itself, never both take it
  const pkg = await (await import("@/lib/packages")).packageCheck(tx, p.id, opts.qty, opts.eventDate, lastHeldDay(opts.eventDate, heldUntil), heldUntil);
  if (pkg && pkg.limit < opts.qty) return { ok: false, reason: "unavailable", free: Math.min(pkg.limit, await checkBookable(p.id, p.quantity, opts.eventDate, tx, heldUntil)), ...(pkg.message ? { message: pkg.message } : {}) };

  const free = await checkBookable(p.id, p.quantity, opts.eventDate, tx, heldUntil);
  // Main proof 4, A259 (overbookingMode "never" = today: nothing here runs): Admin only, the Owner's listed items, up to
  // their extra units, counted under the same locks; the activity log says what to sub-rent
  let overbooked = 0;
  if (free < opts.qty && opts.overbookRole && opts.channel === "POS") {
    const extra = await (await import("@/lib/overbooking")).overbookExtraFor(tx, p.id, opts.overbookRole);
    if (extra > 0 && (await checkBookable(p.id, p.quantity + extra, opts.eventDate, tx, heldUntil)) >= opts.qty) overbooked = opts.qty - Math.max(0, free);
  }
  if (free < opts.qty && !overbooked) return { ok: false, reason: "unavailable", free };

  if (!orderId) {
    const [o] = await tx
      .insert(orders)
      .values({
        status: opts.status ?? "HOLD",
        channel: opts.channel,
        eventDate: opts.eventDate,
        pickupDate,
        holdExpiresAt: opts.holdExpiresAt ?? null,
        callSid: opts.callSid ?? null,
      })
      .returning({ id: orders.id });
    orderId = o.id;
  } else if (opts.holdExpiresAt) {
    await tx.update(orders).set({ holdExpiresAt: opts.holdExpiresAt }).where(eq(orders.id, orderId));
  }

  const [existing] = await tx
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.orderId, orderId), eq(orderItems.productId, p.id)));
  // Laser gun items keep one line per item added, so "the third pack" is the third one added (Abraham, Nov 24, 2026)
  const ownLine = (await tx.execute(sql`SELECT 1 FROM products q JOIN categories c ON c.id = q.category_id WHERE q.id = ${p.id} AND c.name ~* 'laser'`)).rows.length > 0;
  if (existing && !ownLine) {
    await tx
      .update(orderItems)
      .set({ qty: existing.qty + opts.qty })
      .where(eq(orderItems.id, existing.id));
  } else if (ownLine) {
    // one line per laser set, so every third set can be priced on its own (Nov 25, 2026, 4:03 PM)
    for (let n = 0; n < opts.qty; n++) await tx.insert(orderItems).values({ orderId, productId: p.id, qty: 1, unitPriceCents: p.price_cents });
  } else {
    await tx.insert(orderItems).values({ orderId, productId: p.id, qty: opts.qty, unitPriceCents: p.price_cents });
  }
  await recalcSubtotal(tx, orderId);
  if (overbooked) await tx.insert(schema.auditLog).values({ action: "order.overbooked", entityType: "order", entityId: String(orderId), after: { productId: p.id, qty: opts.qty, short: overbooked, eventDate: opts.eventDate, role: opts.overbookRole } });
  return { ok: true, orderId };
}

/**
 * Laser guns add-on price (Abraham, Nov 19, 2026): the add-on prices ($75 six-pack, $50 four-pack) apply only while an
 * inflatable maze is on the same booking. Without a maze, the guns are charged the regular price of the same guns
 * (the "6 Laser Guns" / "4 Laser Guns" item); with a maze again, the add-on price comes back. Nothing else changes.
 */
export const LASER_ADDONS_GROUP = "Laser tag add-ons";
/** "Laser tag: every third set half price" (Admin > Offers; on unless the Owner turns it off). */
export async function laserThirdSetHalfOn(tx: { execute: typeof db.execute }): Promise<boolean> {
  const r = await tx.execute(sql`SELECT value FROM app_settings WHERE key = 'laserThirdSetHalfOn'`);
  const v = (r.rows[0] as { value: unknown } | undefined)?.value;
  // Pricing audit PA-11: "ruleOnly" follows the every Nth pack numbers whatever this switch says ("today" = the switch)
  const { laserPackOn } = await import("@/lib/pa-options");
  return laserPackOn(!(v === false || v === "false"), await laserPackSwitchMode(tx));
}

/** PA-11: the Owner's choice between the old third pack switch and the every Nth pack numbers ("today" to start). */
async function laserPackSwitchMode(tx: { execute: typeof db.execute }) {
  const { paChoice } = await import("@/lib/pa-options");
  const r = await tx.execute(sql`SELECT value FROM app_settings WHERE key = 'laserPackOldSwitch' LIMIT 1`);
  return paChoice("laserPackOldSwitch", { laserPackOldSwitch: (r.rows[0] as { value?: unknown } | undefined)?.value });
}

/**
 * Q30 (Abraham, Dec 2, 2026, 12:10 AM): every Nth pack (3 to start: the 3rd, 6th, 9th ...) is this percent off (50 to
 * start). Both in Admin (Offers and discounts); read in the booking's own transaction.
 */
export async function laserPackRule(tx: { execute: typeof db.execute }): Promise<{ every: number; percent: number }> {
  const r = await tx.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('laserPackEvery', 'laserPackPercent')`);
  const m = new Map((r.rows as { key: string; value: unknown }[]).map((x) => [x.key, Number(x.value)]));
  const every = m.get("laserPackEvery");
  const percent = m.get("laserPackPercent");
  const rule = {
    every: every !== undefined && Number.isInteger(every) && every >= 2 && every <= 20 ? every : 3,
    percent: percent !== undefined && Number.isFinite(percent) && percent > 0 && percent <= 100 ? percent : 50,
  };
  // Pricing audit PA-11: "oldFixed" keeps the old switch's every 3rd pack at 50 percent
  const { laserPackNumbers } = await import("@/lib/pa-options");
  return laserPackNumbers(rule, await laserPackSwitchMode(tx));
}

/**
 * Laser tag line prices, in the order the lines were added (Nov 24, 2026: shared by saved orders, the booking screen's
 * live total and the phone's spoken price). Extra gun sets: the add-on price with a maze on the booking, else the
 * regular price of the same size set. "Laser tag: every third set half price" (Abraham, Nov 25, 2026, 4:03 PM): when
 * on, every 3rd full set (a maze with its guns) is half price (the cheapest of each 3), and every 3rd gun set is half
 * price: the sets in the order added, the maze's own guns counting as the first set (Nov 26, 2026). Each line is
 * halved at most once, from its catalog price. Off: no third-set discount. Prices before tax.
 */
export async function laserAddonPrices(tx: { execute: typeof db.execute }, rows: { key: number; name: string; cat: string; priceCents: number; productId?: number }[], halfOn?: boolean): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  const base = (x: { cat: string }) => x.cat !== LASER_ADDONS_GROUP && /laser/i.test(x.cat);
  const addons = rows.filter((x) => x.cat === LASER_ADDONS_GROUP);
  const fullSets = rows.filter((x) => base(x) && /maze/i.test(x.name));
  const hasMaze = fullSets.length > 0;
  // Guns-only sets (6 or 4 laser guns, no maze) count as gun sets on a booking with no maze (Abraham, Nov 25, 2026, 15:06)
  const plainSets = hasMaze ? [] : rows.filter((x) => base(x) && !/maze/i.test(x.name) && /\d+\s+laser guns/i.test(x.name));
  if (!addons.length && !plainSets.length && !fullSets.length) return out;
  // Item 52 (Abraham, Dec 2, 2026): each add-on's own price with a maze and without one (Catalog); blank = as before
  const rules = addons.length ? await (await import("@/lib/laser-addon-rules")).addonRules(tx) : {};
  for (const a of addons) {
    let target = a.priceCents;
    const own = a.productId !== undefined ? rules[String(a.productId)] : undefined;
    if (hasMaze && own?.withMaze !== undefined) target = own.withMaze;
    else if (!hasMaze && own?.noMaze !== undefined) target = own.noMaze;
    else if (!hasMaze) {
      const n = /(\d+)\s*-?\s*pack/i.exec(a.name)?.[1];
      if (n) {
        const reg = await tx.execute(sql`
          SELECT p.price_cents FROM products p JOIN categories c ON c.id = p.category_id
          WHERE c.name <> ${LASER_ADDONS_GROUP} AND c.name ~* 'laser' AND p.name !~* 'maze' AND p.name ~* ${`(^|[^0-9])${n}[[:space:]]+laser guns`}
          ORDER BY p.active DESC, p.id LIMIT 1`);
        const price = (reg.rows[0] as { price_cents: number } | undefined)?.price_cents;
        if (price) target = price;
      }
    }
    out.set(a.key, target);
  }
  for (const pl of plainSets) out.set(pl.key, pl.priceCents);
  for (const f of fullSets) out.set(f.key, f.priceCents);
  if (!(halfOn ?? (await laserThirdSetHalfOn(tx)))) return out;
  const rule = await laserPackRule(tx);
  const cut = (c: number) => Math.round((c * (100 - rule.percent)) / 100);
  // Gun sets (Abraham, Nov 26, 2026, key 9 offer): every laser set on the booking counts in the order it was added,
  // the maze's own guns being the first set; every 3rd set is half its catalog price (with the cap of 3 sets on the
  // phone, the third one). The set halved is the one added third, so the price the caller hears is the price charged
  // (this replaces the Nov 25, 5:06 PM "cheapest set" choice for gun sets).
  const sets = [...(hasMaze ? fullSets : []), ...addons, ...plainSets].sort((x, y) => x.key - y.key);
  // Payments decision Y8: "wholeOrder" counts every set of the booking together, in the order added, and the Nth set
  // (full sets too) gets the lower price ("perGroup" = gun sets and full sets each counted on their own, below, today)
  const countRow = (await tx.execute(sql`SELECT value FROM app_settings WHERE key = 'laserPackCount' LIMIT 1`)).rows[0] as { value?: unknown } | undefined;
  const { yChoice } = await import("@/lib/y-options");
  if (yChoice("laserPackCount", { laserPackCount: countRow?.value }) === "wholeOrder") {
    sets.forEach((a, i) => {
      if (i % rule.every === rule.every - 1) out.set(a.key, cut(out.get(a.key) ?? a.priceCents));
    });
    return out;
  }
  // Q30: every Nth pack (Admin, 3 to start) at the Admin percent off (50 to start): with a maze, off the Additional
  // pack price ($37.50 for a 6-pack, $25 for a 4-pack); without one, off the guns-only price ($55, $37.50)
  sets.forEach((a, i) => {
    if (i % rule.every === rule.every - 1 && !fullSets.includes(a)) out.set(a.key, cut(out.get(a.key) ?? a.priceCents));
  });
  // Full sets (a maze with its guns) are counted apart: for every N, the cheapest is off (Nov 25, 2026, 5:06 PM)
  const n = Math.floor(fullSets.length / rule.every);
  const byAdded = [...fullSets].sort((x, y) => x.key - y.key);
  const third = (a: (typeof rows)[number]) => (byAdded.indexOf(a) % rule.every === rule.every - 1 ? 0 : 1);
  byAdded
    .slice()
    .sort((x, y) => (out.get(x.key) ?? x.priceCents) - (out.get(y.key) ?? y.priceCents) || third(x) - third(y) || y.key - x.key)
    .slice(0, n)
    .forEach((a) => out.set(a.key, cut(out.get(a.key) ?? a.priceCents)));
  return out;
}

/**
 * Q29 (Abraham, Dec 2, 2026): paddle boats per order: boats 1 and 2 at $60 each, boat 3 and after at $45 each (7 boats
 * = $345). Both prices and the boat the lower price starts from are Admin settings. Normal item pricing, never a
 * discount (outside the combine rules).
 */
export async function paddleTierRule(tx: { execute: typeof db.execute }): Promise<{ first: number | null; later: number; from: number }> {
  const r = await tx.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('paddleBoatPriceCents', 'paddleBoatLaterPriceCents', 'paddleBoatLaterFrom', 'paddleBoatPriceMode')`);
  const m = new Map((r.rows as { key: string; value: unknown }[]).filter((x) => x.value !== "" && x.value !== null).map((x) => [x.key, Number(x.value)]));
  const cents = (k: string) => {
    const v = m.get(k);
    return v !== undefined && Number.isInteger(v) && v >= 0 && v <= 1_000_000 ? v : null;
  };
  const from = m.get("paddleBoatLaterFrom");
  // the first price: the Admin price when set, else the boat's own catalog price ($60)
  // Pricing audit PA-12: "fixed60" always charges $60 for the first boats ("today" = the Admin price, else the catalog)
  const { paChoice, paddleFirstPrice } = await import("@/lib/pa-options");
  const mode = paChoice("paddleBoatPriceMode", { paddleBoatPriceMode: (r.rows as { key: string; value: unknown }[]).find((x) => x.key === "paddleBoatPriceMode")?.value });
  return { first: paddleFirstPrice(cents("paddleBoatPriceCents"), mode), later: cents("paddleBoatLaterPriceCents") ?? 4500, from: from !== undefined && Number.isInteger(from) && from >= 1 && from <= 100 ? from : 3 };
}

/** A paddle boat (its category is Paddle Boats). */
export const isPaddleCat = (cat: string) => /paddle/i.test(cat);
/**
 * Deep check A-13 (Dec 3, 2026): pricing, the phone and stock find laser tag and paddle boats by the word in the
 * category's name. Until each section reads a Kind field, the Catalog warns before a new or renamed category changes
 * which rules it gets (renaming "Laser Tag" to "Laser Games" keeps them; "Pedal Boats" would lose the paddle tiers).
 */
export const categoryRuleKind = (name: string): "laser" | "paddle" | "other" => (/laser/i.test(name) ? "laser" : isPaddleCat(name) ? "paddle" : "other");
export const RULE_KIND_LABEL = { laser: "laser tag rules (every third set half price, set pools)", paddle: "paddle boat rules (tier prices)", other: "no special price rules" } as const;

/**
 * The paddle boats of a booking split into the two prices: in the order added, boats before `from` at the first price,
 * the rest at the later price. Returns, per product, how many at each price.
 */
export function paddleSplit(lines: { productId: number; qty: number }[], rule: { from: number }): Map<number, { first: number; later: number }> {
  const out = new Map<number, { first: number; later: number }>();
  let n = 0;
  for (const l of lines) {
    const t = out.get(l.productId) ?? { first: 0, later: 0 };
    for (let i = 0; i < l.qty; i++) {
      n++;
      if (n < rule.from) t.first++;
      else t.later++;
    }
    out.set(l.productId, t);
  }
  return out;
}

/**
 * Q29: a booking's paddle boat lines become one line at the first price and one at the later price per boat item. The
 * existing line ids are kept (only counts and prices change); a line left with no boats is taken off the order.
 */
async function repricePaddleBoats(tx: Tx | typeof db, orderId: number) {
  const r = await tx.execute(sql`
    SELECT oi.id, oi.product_id, oi.qty, oi.unit_price_cents, p.price_cents, c.name AS cat
    FROM order_items oi JOIN products p ON p.id = oi.product_id JOIN categories c ON c.id = p.category_id
    WHERE oi.order_id = ${orderId} ORDER BY oi.id`);
  const rows = (r.rows as { id: number; product_id: number; qty: number; unit_price_cents: number; price_cents: number; cat: string }[])
    .filter((x) => isPaddleCat(String(x.cat)))
    .map((x) => ({ id: Number(x.id), productId: Number(x.product_id), qty: Number(x.qty), price: Number(x.unit_price_cents), catalog: Number(x.price_cents) }));
  if (!rows.length) return;
  // Payments decision Y10: the Owner's paddle boat price table (blank = the two prices below, today)
  const table = await paddleTableFor(tx, orderId);
  if (table) {
    for (const [productId, want] of paddleTableSplit(rows, table, (pid) => rows.find((x) => x.productId === pid)!.catalog)) await setPaddleLines(tx, orderId, productId, rows.filter((x) => x.productId === productId), want.map((w) => ({ qty: w.qty, price: w.cents })));
    return;
  }
  const rule = await paddleTierRule(tx);
  for (const [productId, t] of paddleSplit(rows, rule)) {
    const mine = rows.filter((x) => x.productId === productId);
    const want = [
      { qty: t.first, price: rule.first ?? mine[0].catalog },
      { qty: t.later, price: rule.later },
    ].filter((w) => w.qty > 0);
    if (mine.length === want.length && mine.every((m, i) => m.qty === want[i].qty && m.price === want[i].price)) continue;
    for (let i = 0; i < Math.max(mine.length, want.length); i++) {
      const m = mine[i];
      const w = want[i];
      if (m && w) await tx.execute(sql`UPDATE order_items SET qty = ${w.qty}, unit_price_cents = ${w.price} WHERE id = ${m.id}`);
      else if (m) await tx.execute(sql`DELETE FROM order_items WHERE id = ${m.id}`);
      else if (w) await tx.execute(sql`INSERT INTO order_items (order_id, product_id, qty, unit_price_cents) VALUES (${orderId}, ${productId}, ${w.qty}, ${w.price})`);
    }
  }
}

/**
 * Payments decision Y8: with the Owner's switch laserPackHolidayOff (off to start), no every Nth pack price on a booking
 * in a Chanukah or Chol Hamoed week. Returns false then (the pack price is off), else undefined (the usual switch).
 */
export async function laserPackHolidayHalf(tx: { execute: typeof db.execute }, eventDate: string | null | undefined): Promise<false | undefined> {
  if (!eventDate) return undefined;
  const r = (await tx.execute(sql`SELECT value FROM app_settings WHERE key = 'laserPackHolidayOff' LIMIT 1`)).rows[0] as { value?: unknown } | undefined;
  const { yOn } = await import("@/lib/y-options");
  if (!yOn(r?.value)) return undefined;
  const { holidayWeek } = await import("@/lib/holiday-rentals");
  return holidayWeek(String(eventDate).slice(0, 10)) ? false : undefined;
}

/** Payments decision Y10: the price table's tiers for this order's date, or null (blank table = today's two prices). */
export async function paddleTableFor(tx: { execute: typeof db.execute }, orderIdOrDate: number | string): Promise<import("@/lib/y-options").PaddleTier[] | null> {
  const raw = ((await tx.execute(sql`SELECT value FROM app_settings WHERE key = 'paddleTierTable' LIMIT 1`)).rows[0] as { value?: unknown } | undefined)?.value;
  if (!String(raw ?? "").trim()) return null;
  const date = typeof orderIdOrDate === "string" ? orderIdOrDate : String(((await tx.execute(sql`SELECT event_date::text AS d FROM orders WHERE id = ${orderIdOrDate}`)).rows[0] as { d?: string } | undefined)?.d ?? "");
  const { paddleTiersFor } = await import("@/lib/y-options");
  const tiers = paddleTiersFor(raw, date.slice(0, 10));
  return tiers.length ? tiers : null;
}

/** One boat item's lines made to match `want` (ids kept; extra lines taken off, missing ones added). */
async function setPaddleLines(tx: Tx | typeof db, orderId: number, productId: number, mine: { id: number; qty: number; price: number }[], want: { qty: number; price: number }[]) {
  if (mine.length === want.length && mine.every((m, i) => m.qty === want[i].qty && m.price === want[i].price)) return;
  for (let i = 0; i < Math.max(mine.length, want.length); i++) {
    const m = mine[i];
    const w = want[i];
    if (m && w) await tx.execute(sql`UPDATE order_items SET qty = ${w.qty}, unit_price_cents = ${w.price} WHERE id = ${m.id}`);
    else if (m) await tx.execute(sql`DELETE FROM order_items WHERE id = ${m.id}`);
    else if (w) await tx.execute(sql`INSERT INTO order_items (order_id, product_id, qty, unit_price_cents) VALUES (${orderId}, ${productId}, ${w.qty}, ${w.price})`);
  }
}

async function repriceLaserAddOns(tx: Tx | typeof db, orderId: number) {
  await repricePaddleBoats(tx, orderId);
  await repriceOceanBalls(tx, orderId);
  const day = (await tx.execute(sql`SELECT event_date::text AS d FROM orders WHERE id = ${orderId}`)).rows[0] as { d?: string } | undefined;
  const r = await tx.execute(sql`
    SELECT oi.id, oi.unit_price_cents, p.id AS product_id, p.name, p.price_cents, c.name AS cat
    FROM order_items oi JOIN products p ON p.id = oi.product_id JOIN categories c ON c.id = p.category_id
    WHERE oi.order_id = ${orderId}`);
  const rows = r.rows as { id: number; unit_price_cents: number; product_id: number; name: string; price_cents: number; cat: string }[];
  const targets = await laserAddonPrices(tx, rows.map((x) => ({ key: x.id, name: x.name, cat: x.cat, priceCents: x.price_cents, productId: Number(x.product_id) })), await laserPackHolidayHalf(tx, day?.d));
  for (const a of rows) {
    const target = targets.get(a.id);
    if (target !== undefined && target !== a.unit_price_cents) await tx.execute(sql`UPDATE order_items SET unit_price_cents = ${target} WHERE id = ${a.id}`);
  }
}

/**
 * Decision 29 (Abraham, Nov 29, 2026, 3:48 PM): what adding one of this item adds to the booking's total before
 * delivery and tax, worked out by the cart's own pricing (laser set prices, the one offer, the second day of a
 * two-day booking), so the price a phone offer says is always the price charged. Nothing is saved (rolled back).
 */
export async function addOnChargeCents(orderId: number, productId: number): Promise<number> {
  const UNDO = new Error("undo");
  let out: number | null = null;
  const subtotal = async (tx: Tx) => Number(((await tx.execute(sql`SELECT subtotal_cents FROM orders WHERE id = ${orderId}`)).rows[0] as { subtotal_cents: number } | undefined)?.subtotal_cents ?? 0);
  await db
    .transaction(async (tx) => {
      await recalcSubtotal(tx, orderId);
      const before = await subtotal(tx);
      const [p] = await tx.select({ price: products.priceCents }).from(products).where(eq(products.id, productId));
      if (!p) throw UNDO;
      await tx.execute(sql`INSERT INTO order_items (order_id, product_id, qty, unit_price_cents) VALUES (${orderId}, ${productId}, 1, ${p.price})`);
      await recalcSubtotal(tx, orderId);
      out = (await subtotal(tx)) - before;
      throw UNDO;
    })
    .catch((e) => {
      if (e !== UNDO) throw e;
    });
  if (out === null) {
    const [p] = await db.select({ price: products.priceCents }).from(products).where(eq(products.id, productId));
    return p?.price ?? 0;
  }
  return out;
}

/**
 * Books B4 (Dec 3, 2026): the part of this order's rentals that is not taxed (catalog items on the Owner's untaxedItems
 * list, by product number or exact name). Blank list (today): 0, every item taxed.
 */
// New plan WF-34 (taxCategoriesOn, Off = today): items whose tax category is "not taxed" are left out too
export async function orderUntaxedCents(tx: { execute: typeof db.execute }, orderId: number, capCents: number): Promise<number> {
  const rows = (await tx.execute(sql`SELECT key, value FROM app_settings WHERE key IN ('untaxedItems', 'taxCategoriesOn', 'taxCategoryList')`)).rows as { key: string; value: unknown }[];
  const st: Record<string, unknown> = {};
  for (const x of rows) st[x.key] = x.value && typeof x.value === "object" && "value" in (x.value as object) ? (x.value as { value: unknown }).value : x.value;
  const { untaxedActive } = await import("@/lib/tax-categories");
  if (!untaxedActive(st)) return 0;
  const r = await tx.execute(sql`SELECT oi.product_id, oi.qty, oi.unit_price_cents, p.name, p.details->>'_taxCategory' AS tax_category FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ${orderId}`);
  const { untaxedCents } = await import("@/lib/y-options");
  return untaxedCents((r.rows as { product_id: number; qty: number; unit_price_cents: number; name: string; tax_category: string | null }[]).map((x) => ({ productId: Number(x.product_id), name: String(x.name ?? ""), qty: Number(x.qty), unitPriceCents: Number(x.unit_price_cents), taxCategory: x.tax_category ?? null })), st, capCents);
}

/**
 * New plan WF-35 (Website-First p7 §6, p10 test 9; switch lockLinePricesWhenConfirmed, Off = today): once an order is
 * confirmed or has money on it, a later change of a catalog price, a laser or paddle boat rule or an offer never
 * rewrites its lines or its offer. Lines added later (Edit Order) are priced as usual and summed with the kept ones.
 */
export async function pricesFrozen(tx: Tx | typeof db, orderId: number): Promise<boolean> {
  const sw = (await tx.execute(sql`SELECT value FROM app_settings WHERE key = 'lockLinePricesWhenConfirmed'`)).rows[0] as { value: unknown } | undefined;
  const v = sw?.value && typeof sw.value === "object" && "value" in (sw.value as object) ? (sw.value as { value: unknown }).value : sw?.value;
  if (!(v === true || v === "true")) return false;
  const o = (await tx.execute(sql`SELECT status, paid_cents FROM orders WHERE id = ${orderId}`)).rows[0] as { status: string; paid_cents: number } | undefined;
  return Boolean(o && (Number(o.paid_cents) > 0 || ["CONFIRMED", "DELIVERED", "PICKED_UP"].includes(o.status)));
}

export async function recalcSubtotal(tx: Tx | typeof db, orderId: number, opts: { itemsEdited?: boolean } = {}) {
  // Audit D (Dec 3, 2026): an edit of the items is a new pricing of those items (the tiers of paddle boats and laser
  // sets are worked out again, as with the switch off); only a later catalog, rule or offer change is kept out
  const frozen = !opts.itemsEdited && (await pricesFrozen(tx, orderId));
  if (!frozen) await repriceLaserAddOns(tx, orderId);
  // Main plan row 24 (WF-28 / WF-29): day and season prices and customer price lists on item lines, after the laser and
  // paddle boat prices and before the hand price and the one offer. Both switches Off (default) = no read beyond one
  // settings row, no write: today's prices. Kept in its own module: src/lib/rule-types/line-prices.ts
  if (!frozen) await (await import("@/lib/rule-types/line-prices")).applyLineRulesInTx(tx, orderId);
  // Price on an order by hand (new plan item 58, Dec 2, 2026): the Owner's rentals amount, no offer on top; the sales
  // tax below is worked out on it as usual. Null = the usual price.
  const handRow = (await tx.execute(sql`SELECT hand_price_cents FROM orders WHERE id = ${orderId}`)).rows[0] as { hand_price_cents: number | null } | undefined;
  const hand = handRow?.hand_price_cents === null || handRow?.hand_price_cents === undefined ? null : Number(handRow.hand_price_cents);
  // Offers (Abraham, Nov 17, 2026; Owner switches, all off by default): the rentals total after the one offer
  const { bestOfferChoice, offerSwitches } = await import("@/lib/offers");
  const kept = frozen ? ((await tx.execute(sql`SELECT offer_discount_cents, offer_note FROM orders WHERE id = ${orderId}`)).rows[0] as { offer_discount_cents: number | null; offer_note: string | null } | undefined) : undefined;
  const offer = hand !== null ? { discountCents: 0, note: null, applied: [], leftOut: [] } : kept ? { discountCents: Number(kept.offer_discount_cents ?? 0), note: kept.offer_note, applied: [], leftOut: [] } : await bestOfferChoice(tx, orderId, await offerSwitches(tx));
  // One discount per order (Abraham, Dec 2, 2026, 12:04 AM): what was applied when another discount was left out, for
  // the "Only one discount can be used per order" line on the pay page, the receipt and the phone's read-back
  const { oneDiscountKind } = await import("@/lib/discount-combine");
  const kind = oneDiscountKind(offer.applied, offer.leftOut);
  if (frozen) {
    // the one-discount note stays as it was when the order was priced
  } else if (kind) await tx.execute(sql`INSERT INTO app_settings (key, value, updated_at) VALUES (${`one_discount:order:${orderId}`}, ${JSON.stringify({ kind, applied: offer.applied, leftOut: offer.leftOut })}::jsonb, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
  else await tx.execute(sql`DELETE FROM app_settings WHERE key = ${`one_discount:order:${orderId}`}`);
  const was = (await tx.execute(sql`SELECT offer_note FROM orders WHERE id = ${orderId}`)).rows[0] as { offer_note: string | null } | undefined;
  await tx.execute(sql`
    UPDATE orders SET
      subtotal_cents = ${hand !== null ? sql`${hand}` : sql`COALESCE((SELECT SUM(qty * unit_price_cents) FROM order_items WHERE order_id = ${orderId}), 0) - ${offer.discountCents}`},
      offer_discount_cents = ${offer.discountCents},
      offer_note = ${offer.note},
      updated_at = now()
    WHERE id = ${orderId}
  `);
  // New plan WF-27 (switch priceRuleVersionsOn, Off = nothing written): each line keeps the rule and version that priced it
  await (await import("@/lib/price-rules")).stampLineRules(tx, orderId);
  // CR-B31 (Main proof part 1; switch lineTaxSnapshotOn, Off = nothing written): each line's tax category, rate, taxable amount and overrides
  await (await import("@/lib/line-tax-snapshot")).stampLineTax(tx, orderId);
  // Audit H2 (Nov 24, 2026): an order already priced keeps its total in step with its rentals: the same delivery fee,
  // sales tax on the new amount. A changed offer can change the delivery fee (the 4th Sunday), so it is priced again.
  const r = await tx.execute(sql`SELECT subtotal_cents, delivery_fee_cents, tax_percent, total_cents FROM orders WHERE id = ${orderId}`);
  const o = r.rows[0] as { subtotal_cents: number; delivery_fee_cents: number | null; tax_percent: string | null; total_cents: number | null } | undefined;
  if (!o || o.total_cents === null) return;
  if ((was?.offer_note ?? null) !== (offer.note ?? null) || o.tax_percent === null) {
    await tx.execute(sql`UPDATE orders SET total_cents = NULL, tax_cents = 0, delivery_fee_cents = 0, delivery_zone = NULL WHERE id = ${orderId}`);
    return;
  }
  const { taxOn } = await import("@/lib/pricing");
  const { serviceSumsFor, withServices } = await import("@/lib/order-services");
  const sub = Number(o.subtotal_cents);
  const fee = Number(o.delivery_fee_cents);
  // Payments decision Y20: delivery untaxed only with the Owner's switch (off = taxed, as today)
  const free = (await tx.execute(sql`SELECT value FROM app_settings WHERE key = 'deliveryTaxFree' LIMIT 1`)).rows[0] as { value?: unknown } | undefined;
  const { taxedDelivery } = await import("@/lib/y-options");
  const tax = taxOn(sub - (await orderUntaxedCents(tx, orderId, sub)) + taxedDelivery(fee, { deliveryTaxFree: free?.value }), String(o.tax_percent));
  // order discounts (Dec 2, 2026): worked out again on the new rentals amount ($0 floor)
  await (await import("@/lib/order-discounts")).refreshDiscounts(tx as never, orderId, { subtotalCents: sub, deliveryFeeCents: fee });
  // Custom-amount services (Nov 26, 2026) stay in the total and the sales tax
  const w = withServices({ subtotalCents: sub, deliveryFeeCents: fee, taxPercent: String(o.tax_percent), taxCents: tax, totalCents: sub + fee + tax }, await serviceSumsFor(orderId, tx as typeof db));
  await tx.execute(sql`UPDATE orders SET tax_cents = ${w.taxCents}, total_cents = ${w.totalCents}, services_cents = ${w.servicesCents}, services_tax_cents = ${w.servicesTaxCents} WHERE id = ${orderId}`);
  // New plan CR-12 (switch pricingOrderSpec71, Off = nothing): the document's pricing order
  await (await import("@/lib/price-pipeline")).applyPricingOrderSpec71(tx, orderId);
  // New plan WF-37: a sales tax set by hand (taxOverrideOn) stays after the tax is worked out again, like the hand price
  await (await import("@/lib/tax-override")).reapplyTaxOverride(tx, orderId);
}

/**
 * Recompute an order's rentals total and offers (after a customer, date or offer switch changes). Orders with no item
 * lines (an Owner custom charge, or an amount set by hand) keep their amount.
 */
export async function refreshOrderTotals(orderId: number) {
  const [line] = await db.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.orderId, orderId)).limit(1);
  if (line) await recalcSubtotal(db, orderId);
}

/** Phone cart: add one product to the caller's held order. */
export async function reserveItem(opts: Parameters<typeof reserveInTx>[1]): Promise<ReserveResult> {
  const refused = await previewRefused("reserveItem"); // WF-4
  if (refused) return refused;
  const pickupDate = opts.pickupDate ?? pickupDateFor(opts.eventDate, await getSettings());
  return db.transaction((tx) => reserveInTx(tx, { ...opts, pickupDate }));
}

/**
 * POS: create a whole order with several items in one transaction.
 * Products are locked in id order to avoid deadlocks.
 */
export async function createOrderWithItems(opts: {
  items: { productId: number; qty: number }[];
  eventDate: string;
  channel: Channel;
  status: OrderStatus;
  holdExpiresAt?: Date | null;
  customer?: { name: string; phone?: string | null; email?: string | null; address?: string | null };
  deliveryAddress?: string | null;
  deliveryTime?: string | null;
  notes?: string | null;
  paymentMethod?: string | null;
  paidCents?: number;
  /** Thursday to Sunday (Abraham, Nov 17, 2026): the Monday pickup instead of the next open day */
  pickupDate?: string;
  /** New plan A458 (surfaceAccessoriesOn, Off = ignored): the setup surface staff picked; its free accessories are added in the same transaction */
  surface?: string | null;
  /** Main proof 4, A259 (overbookingMode, "never" = ignored): the Admin staff role booking (New Booking passes it) */
  overbookRole?: string | null;
}): Promise<ReserveResult> {
  const refused = await previewRefused("createOrderWithItems"); // WF-4
  if (refused) return refused;
  const items = [...opts.items].filter((i) => i.qty > 0).sort((a, b) => a.productId - b.productId);
  if (!items.length) return { ok: false, reason: "not_found" };
  const pickupDate = opts.pickupDate ?? pickupDateFor(opts.eventDate, await getSettings());
  // The additional gun packs only with an inflatable maze in the same booking (Abraham, Nov 24, 2026)
  {
    let addon = false;
    for (const it of items) if (await isLaserAddon(db, it.productId)) addon = true;
    if (addon && !(await productsHaveMaze(db, items.map((it) => it.productId))) && (await (await import("@/lib/laser-addon-rules")).addonsNeedMaze(db))) return { ok: false, reason: "needs_maze" };
  }
  // deep check addendum: the Owner's option rules for this booking (its channel, items, categories and customer)
  const so = await import("@/lib/setting-options");
  const productIds = items.map((i) => i.productId);
  const feeCtx = { channel: opts.channel === "PHONE" ? "phone" : opts.channel === "WEB" ? "website" : "admin", productIds, categoryIds: await so.categoriesOf(productIds).catch(() => []) } as const;
  const autoFees = await (await import("@/lib/fees-tax")).autoFeesForBooking(so.applyOptionRules((await getSettings()) as unknown as Record<string, unknown>, feeCtx), opts.eventDate);
  // A458 (surfaceAccessoriesOn, Off = none): the surface's accessories are locked with the items, in the same statement
  const surfaceIds = opts.surface ? await (await import("@/lib/surface-accessories")).surfaceAccessoryIdsFor(db as never, opts.surface) : [];
  try {
    return await db.transaction(async (tx) => {
      // K2 (deep check 06:00 M48): every item of the booking locked up front, in one id-ordered statement, so a later
      // item never takes a lower-numbered lock after a higher one (two bookings at once could deadlock)
      await lockStock(tx, [...items.map((it) => it.productId), ...surfaceIds]);
      let orderId: number | null = null;
      for (const it of items) {
        const r = await reserveInTx(tx, {
          mazeChecked: true,
          orderId,
          productId: it.productId,
          qty: it.qty,
          eventDate: opts.eventDate,
          pickupDate,
          channel: opts.channel,
          status: opts.status,
          holdExpiresAt: opts.holdExpiresAt ?? null,
          overbookRole: opts.overbookRole ?? null,
        });
        if (!r.ok) {
          // Abort the whole order.
          throw new RollbackSignal(r);
        }
        orderId = r.orderId;
      }
      let customerId: number | null = null;
      if (opts.customer?.name) {
        customerId = await upsertCustomer(tx, opts.customer);
      }
      await tx
        .update(orders)
        .set({
          customerId,
          deliveryAddress: opts.deliveryAddress ?? opts.customer?.address ?? null,
          deliveryTime: opts.deliveryTime ?? null,
          notes: opts.notes ?? null,
          paymentMethod: opts.paymentMethod ?? null,
          paidCents: opts.paidCents ?? 0,
        })
        .where(eq(orders.id, orderId!));
      // deep check A-22: the Owner's automatic added fees (switch autoFeesOn, default Off = none, as today)
      if (autoFees.length) {
        await tx.insert(schema.orderServices).values(autoFees.map((f) => ({ orderId: orderId!, name: f.name, amountCents: f.amountCents, taxable: f.taxed })));
        await tx.update(orders).set({ servicesCents: autoFees.reduce((n, f) => n + f.amountCents, 0) }).where(eq(orders.id, orderId!));
      }
      // Main plan row 24 (WF-33 / CR-14): the Owner's damage waiver line (damageWaiverOn, Owner only, default Off = none,
      // as today; no line until the Owner approves its name). src/lib/rule-types/damage-waiver.ts
      await (await import("@/lib/rule-types/damage-waiver")).addWaiverInTx(tx, orderId!);
      // New plan A458 (surfaceAccessoriesOn, Off = nothing): the free accessories for the surface staff picked; not
      // enough of them free (with accessoryStockCheck On) refuses the whole booking with the reason
      if (opts.surface) {
        const sr = await (await import("@/lib/surface-accessories")).applySurfaceInTx(tx as never, orderId!, opts.surface);
        if (!sr.ok) throw new RollbackSignal({ ok: false, reason: "unavailable", free: 0, message: sr.message });
      }
      // Main proof 3 (feeRulesOn, Off = none, as today): surface, sandbag, guest count, item and category fees
      await (await import("@/lib/rule-types/fee-rules")).addFeeRulesInTx(tx, orderId!);
      return { ok: true as const, orderId: orderId! };
    });
  } catch (e) {
    if (e instanceof RollbackSignal) return e.result;
    throw e;
  }
}

/**
 * Edit order (Abraham, Nov 30, 2026, 10:05 PM ET): put a new list of items and new dates on an EXISTING order (same order
 * number). In one transaction: the order is locked, its own lines are taken off (so its own units never count against
 * it), the dates are set, and every item is reserved again with the same stock and maze rules as a new booking. Not
 * enough stock (or a gun pack without a maze) rolls the whole edit back, so the order stays exactly as it was. Items
 * that were already on the order keep the price they were booked at; added items take the Catalog price.
 */
export async function editOrderItems(
  orderId: number,
  opts: {
    items: { productId: number; qty: number }[];
    eventDate: string;
    pickupDate: string;
    /** New plan WF-12: who made the change, for the field history (orderFieldHistoryOn); `skip` = fields the caller's own log keeps. Edit Order keeps its own. */
    history?: { by: number | null; via: import("@/lib/order-field-history").FieldVia; skip?: readonly import("@/lib/order-field-history").OrderField[] };
    /** New plan A458 (surfaceAccessoriesOn, Off = ignored): the surface staff picked (undefined = the saved one, worked out again for the new items and days; null = none) */
    surface?: string | null;
    userId?: number | null;
  },
): Promise<ReserveResult> {
  const refused = await previewRefused(`editOrderItems #${orderId}`); // WF-4
  if (refused) return refused;
  const items = [...opts.items].filter((i) => i.qty > 0).sort((a, b) => a.productId - b.productId);
  if (!items.length) return { ok: false, reason: "not_found" };
  const fieldTrack = opts.history ? await (await import("@/lib/order-field-history")).trackOrderFields(orderId, opts.history) : null;
  const r = await editOrderItemsInTx(orderId, items, opts);
  if (r.ok) await fieldTrack?.done();
  return r;
}

async function editOrderItemsInTx(orderId: number, items: { productId: number; qty: number }[], opts: { eventDate: string; pickupDate: string; surface?: string | null; userId?: number | null }): Promise<ReserveResult> {
  {
    let addon = false;
    for (const it of items) if (await isLaserAddon(db, it.productId)) addon = true;
    if (addon && !(await productsHaveMaze(db, items.map((it) => it.productId))) && (await (await import("@/lib/laser-addon-rules")).addonsNeedMaze(db))) return { ok: false, reason: "needs_maze" };
  }
  try {
    return await db.transaction(async (tx) => {
      const locked = (await tx.execute(sql`SELECT id, event_details FROM orders WHERE id = ${orderId} FOR UPDATE`)).rows[0] as { event_details?: Record<string, unknown> | null } | undefined;
      const before = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
      const oldPrice = new Map<number, number>();
      for (const l of before) if (!oldPrice.has(l.productId)) oldPrice.set(l.productId, l.unitPriceCents);
      // A458 (surfaceAccessoriesOn, Off = none): the surface's accessories (the one picked, or the one saved) are locked too
      const SA = await import("@/lib/surface-accessories");
      const surfaceIds = await SA.surfaceAccessoryIdsFor(tx as never, opts.surface === undefined ? locked?.event_details?.surfaceKey : opts.surface);
      // the same lock order as a new booking (old and new items together, id order), so two edits never deadlock
      await lockStock(tx, [...new Set([...before.map((l) => l.productId), ...items.map((i) => i.productId), ...surfaceIds])]);
      await tx.delete(orderItems).where(eq(orderItems.orderId, orderId));
      await tx.update(orders).set({ eventDate: opts.eventDate, pickupDate: opts.pickupDate, updatedAt: new Date() }).where(eq(orders.id, orderId));
      for (const it of items) {
        const had = before.filter((l) => l.productId === it.productId).reduce((n, l) => n + l.qty, 0);
        const r = await reserveInTx(tx, { mazeChecked: true, orderId, productId: it.productId, qty: it.qty, eventDate: opts.eventDate, pickupDate: opts.pickupDate, channel: "POS", allowInactive: it.qty <= had });
        if (!r.ok) throw new RollbackSignal(r);
      }
      for (const [productId, cents] of oldPrice) await tx.update(orderItems).set({ unitPriceCents: cents }).where(and(eq(orderItems.orderId, orderId), eq(orderItems.productId, productId)));
      await recalcSubtotal(tx, orderId, { itemsEdited: true });
      // A458: the surface's accessories for the new items and days (Off = nothing); not enough free undoes the whole edit
      const sr = await SA.applySurfaceInTx(tx as never, orderId, opts.surface, opts.userId ?? null);
      if (!sr.ok) throw new RollbackSignal({ ok: false, reason: "unavailable", free: 0, message: sr.message });
      return { ok: true as const, orderId };
    });
  } catch (e) {
    if (e instanceof RollbackSignal) return e.result;
    throw e;
  }
}

class RollbackSignal extends Error {
  constructor(public result: ReserveResult) {
    super("rollback");
  }
}

export type TryResult = { ok: true } | (Exclude<ReserveResult, { ok: true }> & { productId?: number });

/**
 * CR-17 (outage import), the dry run: each order in the list is tried in turn with the same checks, locks and
 * reserveInTx as createOrderWithItems (stock groups, laser pools, blocks, buffers, accessories, packages), so an earlier
 * order in the list counts against a later one. Everything is undone at the end: nothing is saved. `productId` names
 * the item that was short.
 */
export async function tryOrdersUndone(list: { items: { productId: number; qty: number }[]; eventDate: string; pickupDate: string }[]): Promise<TryResult[]> {
  const out: TryResult[] = [];
  // the maze rule for each whole order first, as createOrderWithItems does (read only)
  const needsMaze: boolean[] = [];
  for (const o of list) {
    let addon = false;
    for (const it of o.items) if (await isLaserAddon(db, it.productId)) addon = true;
    needsMaze.push(addon && !(await productsHaveMaze(db, o.items.map((it) => it.productId))) && (await (await import("@/lib/laser-addon-rules")).addonsNeedMaze(db)));
  }
  class Undo extends Error {}
  try {
    await db.transaction(async (tx) => {
      for (const [n, o] of list.entries()) {
        if (needsMaze[n]) {
          out.push({ ok: false, reason: "needs_maze" });
          continue;
        }
        const items = [...o.items].filter((i) => i.qty > 0).sort((a, b) => a.productId - b.productId);
        let at: number | undefined;
        try {
          await tx.transaction(async (sp) => {
            await lockStock(sp, items.map((it) => it.productId));
            let orderId: number | null = null;
            for (const it of items) {
              at = it.productId;
              const r = await reserveInTx(sp as Tx, { mazeChecked: true, orderId, productId: it.productId, qty: it.qty, eventDate: o.eventDate, pickupDate: o.pickupDate, channel: "POS", status: "CONFIRMED" });
              if (!r.ok) throw new RollbackSignal(r);
              orderId = r.orderId;
            }
          });
          out.push({ ok: true });
        } catch (e) {
          if (!(e instanceof RollbackSignal)) throw e;
          out.push({ ...(e.result as Exclude<ReserveResult, { ok: true }>), productId: at });
        }
      }
      throw new Undo("dry run");
    });
  } catch (e) {
    if (!(e instanceof Undo)) throw e;
  }
  return out;
}

export async function upsertCustomer(
  tx: Tx | typeof db,
  c: { name: string; phone?: string | null; email?: string | null; address?: string | null },
): Promise<number> {
  if (c.phone) {
    const [found] = await tx.select().from(customers).where(eq(customers.phone, c.phone)).limit(1);
    if (found) {
      await tx
        .update(customers)
        .set({
          name: c.name || found.name,
          email: c.email || found.email,
          address: c.address || found.address,
        })
        .where(eq(customers.id, found.id));
      return found.id;
    }
  }
  const [row] = await tx
    .insert(customers)
    .values({ name: c.name, phone: c.phone ?? null, email: c.email ?? null, address: c.address ?? null })
    .returning({ id: customers.id });
  return row.id;
}

/** The number an order's texts go to (Abraham, Nov 25, 2026): the order's own text number, else the customer's phone. */
export function orderTextPhone(order: { textPhone?: string | null }, customer: { phone?: string | null } | null | undefined): string | null {
  return order.textPhone || customer?.phone || null;
}

export async function getOrderWithItems(orderId: number) {
  const [o] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!o) return null;
  const items = await db
    .select({
      id: orderItems.id,
      productId: orderItems.productId,
      qty: orderItems.qty,
      unitPriceCents: orderItems.unitPriceCents,
      // WF-27: the rule and version that priced the line (null = not recorded)
      priceRule: orderItems.priceRule,
      name: products.name,
      // Nov 28, 2026 (Abraham, 8:03 PM): "<Category> - <Item>" and the item's photo where staff and receipts show
      // them; `name` stays the item alone for the texts and phone lines that use it
      categoryName: sql<string | null>`(SELECT c.name FROM categories c WHERE c.id = ${products.categoryId})`,
      imageUrl: sql<string | null>`COALESCE(${products.imageUrl}, (SELECT c.image_url FROM categories c WHERE c.id = ${products.categoryId}))`,
    })
    .from(orderItems)
    .innerJoin(products, eq(products.id, orderItems.productId))
    .where(eq(orderItems.orderId, orderId))
    .orderBy(orderItems.id);
  const customer = o.customerId
    ? (await db.select().from(customers).where(eq(customers.id, o.customerId)))[0] ?? null
    : null;
  // Custom-amount services (Nov 26, 2026), in the order they were added (Service 1, 2, ...)
  const services = await (await import("@/lib/order-services")).listServices(orderId);
  return { order: o, items, customer, services };
}

export async function setOrderStatus(orderId: number, status: OrderStatus, extra: Partial<typeof orders.$inferInsert> = {}, why?: { reason: string; userId?: number | null }): Promise<{ ok: true } | { ok: false; message: string }> {
  // New plan WF-17 (orderStatusRulesOn, Off = today): a change outside the allowed table is refused and logged
  const refused = await (await import("@/lib/order-status-rules")).checkStatusChange(orderId, status, { by: why?.userId ?? null, via: why?.userId ? "admin" : "system" });
  if (refused) return { ok: false, message: refused };
  await db
    .update(orders)
    .set({ status, updatedAt: new Date(), ...extra })
    .where(eq(orders.id, orderId));
  if (why) await (await import("@/lib/status-history")).explainStatus(orderId, status, why.reason, why.userId ?? null);
  // Equipment units (Abraham, Nov 15, 2026): a confirmed booking gets its units; a cancelled one gives them back
  if (status === "CONFIRMED") await (await import("@/lib/units")).assignUnits(orderId);
  // deep check A-08 / A-15 (Dec 3, 2026): Delivered, Needs attention and a partly paid booking still to deliver hold
  // units too; the ones still missing are booked (the units already given are never moved)
  else if (status === "DELIVERED" || status === "NEEDS_ATTENTION" || status === "PENDING_PAYMENT") {
    const u = await import("@/lib/units");
    const [o] = await db.select({ status: orders.status, paidCents: orders.paidCents, holdExpiresAt: orders.holdExpiresAt }).from(orders).where(eq(orders.id, orderId)).limit(1);
    if (o && u.holdsUnits(o)) await u.assignUnits(orderId, { quiet: true });
  }
  if (status === "CANCELLED") await (await import("@/lib/units")).releaseUnits(orderId);
  return { ok: true };
}

/** Empty a held cart (keeps the order row as CANCELLED for the call log). */
export async function cancelHold(orderId: number, reason = "Cart emptied (the caller hung up or left the cart)") {
  const res = await db
    .update(orders)
    .set({ status: "CANCELLED", holdExpiresAt: null, updatedAt: new Date(), notes: sql`COALESCE(${orders.notes}, '') || 'Hold released. '` })
    .where(and(eq(orders.id, orderId), eq(orders.status, "HOLD")))
    .returning({ id: orders.id });
  if (res.length) await (await import("@/lib/status-history")).explainStatus(orderId, "CANCELLED", reason);
}

/** Release every hold/payment-pending order whose time ran out. Returns count. */
export async function releaseExpired(): Promise<number> {
  // Deep check Nov 27 (item 7): an order with money on it is never cancelled by the clock (staff decide)
  // Staff hold (Nov 26, 2026): a payment link sent from a staff hold ends as Hold expired (src/lib/staff-hold.ts), never here
  // Deep check Nov 29 14:58 V39-6: one moment for the whole run, so a hold that ends while Sola is being checked is not
  // released unchecked (the list and the release used two different "now" times)
  // Q18: a payment link sent before the Shabbos cut-off is held through Shabbos and its reopen window, never released here
  await (await import("@/lib/payments-closed")).holdSentLinksOverShabbes().catch((e) => console.error("[hold over Shabbos]", e));
  const now = new Date();
  const due = () => and(inArray(orders.status, ["HOLD", "PENDING_PAYMENT"]), lt(orders.holdExpiresAt, now), eq(orders.paidCents, 0), sql`${orders.linkHoldKind} IS DISTINCT FROM 'staff_hold'`);
  // Order 1094 (Nov 29, 2026): before a payment-link or card-page hold is released, Sola's own report is checked; an
  // approved sale for it is recorded instead (src/lib/sola-confirm.ts). A phone cart (HOLD) has no Sola invoice yet.
  const candidates = (await db.select({ id: orders.id, status: orders.status }).from(orders).where(due())).filter((o) => o.status === "PENDING_PAYMENT").map((o) => o.id);
  const { settleBeforeRelease } = await import("@/lib/sola-confirm");
  const settled = await settleBeforeRelease(candidates, "before the hold was released");
  const skip = [...settled.recorded, ...settled.kept];
  // Payments deep check Dec 2 item 1: a phone cart (On hold) whose card try was recorded declined, unclear or never
  // checked in the last 48 hours is looked at in Sola before it is released (a late approval is recorded instead; the
  // order then has money on it and is never cancelled here)
  const carts = (await db.select({ id: orders.id, status: orders.status }).from(orders).where(due())).filter((o) => o.status === "HOLD").map((o) => o.id);
  if (carts.length) {
    const tries = await db
      .select({ id: schema.phonepayAttempts.id, result: schema.phonepayAttempts.result })
      .from(schema.phonepayAttempts)
      .where(and(inArray(schema.phonepayAttempts.orderId, carts), sql`${schema.phonepayAttempts.startedAt} > ${new Date(now.getTime() - (await import("@/lib/payment-timing")).paymentTiming("payTryLookbackHours") * 3600_000)}`));
    const open = tries.filter((a) => a.result !== "paid" && a.result !== "not_connected").map((a) => a.id);
    if (open.length) await (await import("@/lib/sola-phonepay")).recheckUnconfirmedPhoneTries(carts, { alsoTryIds: open }).catch((e) => console.error("[release: phone tries]", (e as Error).message));
  }
  const res = await db
    .update(orders)
    .set({ status: "CANCELLED", updatedAt: new Date(), notes: sql`COALESCE(${orders.notes}, '') || 'Expired hold released. '` })
    .where(skip.length ? and(due(), notInArray(orders.id, skip)) : due())
    .returning({ id: orders.id });
  if (res.length) {
    const { explainStatus } = await import("@/lib/status-history");
    for (const r of res) await explainStatus(r.id, "CANCELLED", "Hold ended: the time ran out before payment");
  }
  return res.length;
}

/** A payment saved halfway (amount saved, the rest not) is finished by a repeat notice only after this long (M26). */
export const RESUME_AFTER_MS = 20_000;

/** Mark an order paid (from Sola webhook or manual entry). Idempotent. */
export async function markPaid(orderId: number, cents: number, method: string, ref?: string | null, opts: { bookDate?: string; book?: { invoiceId?: number; checkNo?: string | null; party?: string | null; notes?: string | null; userId?: number | null }; /** B-20: this day's deposit (total paid that confirms it) when paid with a group */ depositCents?: number } = {}) {
  // Hark's backend list 1 (Nov 26, 2026): two payment callbacks at the same moment could both read the old amount (one
  // payment lost) or both count the same reference (counted twice). The amount is now added in one locked step: the
  // order row is locked, a reference already recorded on this order is ignored, and paid = paid + this payment.
  const counted = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`);
    const [cur] = await tx.select().from(orders).where(eq(orders.id, orderId));
    if (!cur) return { o: null, dupe: false, inProgress: false };
    if (ref) {
      const [seen] = await tx.select({ id: schema.bookEntries.id }).from(schema.bookEntries).where(and(eq(schema.bookEntries.orderId, orderId), eq(schema.bookEntries.ref, ref)));
      if (seen) return { o: cur, dupe: true, inProgress: false };
    }
    if (ref && cur.solaRefNum === ref) {
      // Deep check Nov 27 #7: this payment's amount was saved but the rest (status, Books) did not finish (an error in
      // between). The repeat notice finishes it, without adding the amount again; a finished order is a duplicate.
      // Deep check 06:00 M26: only once the first handling has had time to finish (20 seconds since the amount was
      // saved); a copy arriving while the first is still running is a duplicate, so the paid text goes out once
      const waiting = (cur.status === "PENDING_PAYMENT" || cur.status === "HOLD" || cur.status === "CANCELLED") && cur.paidCents >= cents;
      const unfinished = waiting && cur.updatedAt.getTime() < Date.now() - RESUME_AFTER_MS;
      // Deep check 11-28 R2: still waiting inside the 20 seconds = the first handling may still be running OR may have
      // stopped halfway; it is reported as "in progress" so the Sola notice is answered "try again later" (Sola sends it
      // again, and after the 20 seconds the repeat finishes it), never "already recorded" (Sola would stop for good)
      return unfinished ? { o: { ...cur, paidCents: cur.paidCents - cents }, dupe: false } : { o: cur, dupe: true, inProgress: waiting };
    }
    // a Stripe payment id is the payment's reference in Books, never the order's Sola reference (Nov 30, 2026, 10:23 PM)
    await tx.update(orders).set({ paidCents: sql`${orders.paidCents} + ${cents}`, solaRefNum: ref && method !== "stripe" ? ref : cur.solaRefNum, updatedAt: new Date() }).where(eq(orders.id, orderId));
    return { o: cur, dupe: false, inProgress: false };
  });
  const o = counted.o;
  if (!o) return null;
  if (counted.dupe) return { ...o, duplicate: true as const, inProgress: Boolean(counted.inProgress) }; // duplicate webhook (deep check M26: the caller sends no notice)
  const paid = o.paidCents + cents;
  // Hark's backend list 2: money on an order that was already paid in full (a second charge). It is recorded, the
  // booking stays as it is, the Owner is emailed to refund it, and the customer gets no new "paid" notice.
  const owedBefore = o.totalCents ?? o.subtotalCents;
  // Deep check Nov 30 11:58 B44: money already given back is no longer received (as Books counts it, deep check A13), so
  // a payment after a full refund is not "a second payment on an order already paid in full: refund it" (the Owner was
  // told to refund it while Books booked a real sale; refunding would have made the rental free)
  if (owedBefore > 0 && o.paidCents - (o.refundedCents ?? 0) >= owedBefore && o.status !== "CANCELLED") {
    const [same] = await db
      .update(orders)
      .set({ paymentMethod: method, updatedAt: new Date(), notes: sql`COALESCE(${orders.notes}, '') || ${`Second payment of $${(cents / 100).toFixed(2)} (${method}${ref ? `, ${ref}` : ""}) on an order already paid in full: refund it. `}` })
      .where(eq(orders.id, orderId))
      .returning();
    await overpaidAlert(orderId, cents, method, ref ?? null).catch((e) => console.error("[overpaid alert]", e));
    const { recordBookingPayment } = await import("@/lib/books");
    await recordBookingPayment(orderId, cents, method, ref, opts.bookDate, opts.book);
    return same ? { ...same, overpaid: true as const } : same;
  }
  // Late payment (Abraham, Nov 13, 2026): the hold had already ended. Still free: confirm. Taken: never confirm.
  const { handleLatePayment, holdEnded, claimIfStillFree } = await import("@/lib/late-payment");
  // Code audit M1 (Nov 24, 2026): an order staff cancelled on purpose (Cancel order in Admin) is never brought back by
  // a payment; it goes to Needs attention and the Owner is emailed to refund or re-book. Only an ended hold revives.
  const staffCancelled = o.status === "CANCELLED" && (await cancelledByStaff(orderId));
  const late = !staffCancelled && holdEnded(o);
  // Deep check Nov 27 #4: the whole order checked as one, locked (shared units counted), as "Check availability again"
  // Deep check 09:00 P2: a day "Check availability again" emptied (every item taken, cancelled at $0) has nothing left to
  // confirm; paying it (an old card page with the old amount) is a late payment whose items were taken, never confirmed
  const emptied = late && (await nothingOnOrder(orderId));
  const stillFree = late ? !emptied && (await claimIfStillFree(orderId)) : true;
  // Audit C1 (Nov 24, 2026): confirmed only when paid in full; less than the total needs staff attention
  const owed = o.totalCents ?? o.subtotalCents;
  const short = paid < owed;
  // Staff hold (Nov 26, 2026): paying an order on hold books it; a payment after the hold expired is a late payment
  const waiting = o.status === "PENDING_PAYMENT" || o.status === "HOLD" || o.status === "CANCELLED" || o.status === "ON_HOLD" || o.status === "HOLD_EXPIRED";
  // Hark, Nov 29, 2026, 7:21 PM (order 1096): a partial amount staff chose on purpose with Charge card now is recorded
  // and the order keeps waiting for the rest (Awaiting payment, balance due): never Needs attention, no underpaid email
  const staffPartial = short && waiting && !staffCancelled && !(late && !stillFree) && method === "sola" && ((await staffPartialCharge(orderId, cents)) || (await customerSplitPart(orderId, cents)));
  // Ideas #3 (Dec 4, 2026, payLinkSplitOn, Off): a customer's planned part (several cards) keeps the items held for the
  // Owner's minutes so the next card can be used; null = no hold, as for a partial amount staff chose
  const splitHoldUntil = staffPartial && (await customerSplitPart(orderId, cents)) ? await splitHoldEnd() : null;
  // Books request B-20 (Dec 3, 2026): with deposits active (depositOn "yes" and approved customer words), a payment that
  // reaches the order's deposit confirms it, like staffPartial never Needs attention and no underpaid email; the rest
  // stays due by the balance day. depositOn "no" (the default): nothing here runs, as today.
  let deposit: { cents: number; dueDate: string } | null = null;
  let planFirst = false;
  if (short && waiting && !staffCancelled && !(late && !stillFree)) {
    const dr = await import("@/lib/deposit-rules");
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (dr.depositActive(st)) {
      // Payments A61 (depositPerOrderOn, Off = as today): the Owner's own deposit for this order comes first
      const own = (st.depositPerOrderOn === true || st.depositPerOrderOn === "true") && o.depositOverrideCents != null && o.depositOverrideCents > 0 ? Math.min(owed, o.depositOverrideCents) : null;
      const need = opts.depositCents ?? own ?? (dr.depositRule(st).kind === "perItem" ? await dr.perItemDeposit(orderId, owed) : dr.depositFor(owed, st)); // A57
      if (need !== null && need > 0 && paid >= need) deposit = { cents: need, dueDate: dr.balanceDueDate(o.eventDate, st) };
    }
    // Question (c), built Off: with "Payment Link Takes the Next Part" on, a one-day order whose plan's first part is
    // paid is confirmed like a deposit (no Needs attention, no underpaid email); the next parts stay due on their days
    if (!deposit) {
      const PP = await import("@/lib/payment-plan");
      const part = await PP.planLinkPart(st, { ...o, paidCents: paid });
      if (part && paid >= part.firstCents) {
        deposit = { cents: part.firstCents, dueDate: part.date };
        planFirst = true;
      }
    }
  }
  let status: OrderStatus = staffCancelled ? "NEEDS_ATTENTION" : late && !stillFree ? "NEEDS_ATTENTION" : waiting ? (short ? (deposit ? "CONFIRMED" : staffPartial ? "PENDING_PAYMENT" : "NEEDS_ATTENTION") : "CONFIRMED") : o.status;
  // Decided item A32 (Abraham, Dec 2, 2026, 9:28 AM ET): a cash payment in full brings an automatically cancelled order
  // back to Confirmed (the decision, as for 1103). The alternative, "Ask Before Reviving" (askBeforeRevive, Owner, Off):
  // it goes to Needs staff attention instead, with a note, and staff confirm it themselves.
  let askNote = "";
  if (status === "CONFIRMED" && o.status === "CANCELLED" && !staffCancelled && method === "cash") {
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    if (st.askBeforeRevive === true) {
      status = "NEEDS_ATTENTION";
      askNote = "Paid in full in cash after it was cancelled automatically: check it and confirm it to bring it back (Ask Before Reviving is on). ";
    }
  }
  const dueLeft = staffPartial ? `; $${((owed - paid) / 100).toFixed(2)} still due (${splitHoldUntil ? "the customer is paying with more than one card" : "a partial card payment staff chose"})` : "";
  const depositNote = deposit && planFirst ? `Payment plan: $${(paid / 100).toFixed(2)} paid; $${((owed - paid) / 100).toFixed(2)} left, next part due ${(await import("@/lib/deposit-rules")).writtenDay(deposit.dueDate)}. ` : deposit ? `Deposit $${(paid / 100).toFixed(2)} paid; $${((owed - paid) / 100).toFixed(2)} due by ${(await import("@/lib/deposit-rules")).writtenDay(deposit.dueDate)}. ` : "";
  const shortNote0 = staffCancelled ? "Payment received on an order staff had cancelled: refund or re-book. " : deposit ? depositNote : waiting && short ? `Paid $${(paid / 100).toFixed(2)} of $${(owed / 100).toFixed(2)}${dueLeft}. ` : "";
  const shortNote = shortNote0 + askNote;
  const [updated] = await db
    .update(orders)
    .set({
      paymentMethod: method,
      status,
      holdExpiresAt: splitHoldUntil,
      updatedAt: new Date(),
      notes:
        late || shortNote
          ? sql`COALESCE(${orders.notes}, '') || ${(late ? (stillFree && (!short || deposit) && !askNote ? "Payment arrived after the hold ended; the items were still free, confirmed. " : stillFree ? "Payment arrived after the hold ended. " : "Payment arrived after the hold ended; the items were taken, needs staff attention. ") : "") + shortNote}`
          : sql`${orders.notes}`,
    })
    // Deep check Nov 27 (A3): only while no later payment was added on top of this one; a later payment works the
    // status out from the larger amount, so an earlier "short" result can never land last and undo its "paid in full"
    .where(and(eq(orders.id, orderId), eq(orders.paidCents, paid)))
    .returning();
  if (!updated) {
    const [now] = await db.select().from(orders).where(eq(orders.id, orderId));
    const { recordBookingPayment } = await import("@/lib/books");
    await recordBookingPayment(orderId, cents, method, ref, opts.bookDate, opts.book);
    return now ?? null;
  }
  if (late) await handleLatePayment(orderId, cents, method, stillFree);
  // Custom-amount services on the order now were paid for: they no longer change (Nov 26, 2026)
  await (await import("@/lib/order-services")).lockServices(orderId);
  if (status !== o.status) {
    const paidText = `Paid $${(cents / 100).toFixed(2)} by ${method}`;
    const why = shortNote ? `${paidText}: ${shortNote.trim()}` : paidText;
    await (await import("@/lib/status-history")).explainStatus(orderId, status, late ? (stillFree ? `${why} after the hold ended; the items were still free` : `${why} after the hold ended; the items were taken by another booking`) : why);
  }
  // Deep check 09:00 P2: some items were taken off by "Check availability again" and the old (larger) amount was paid:
  // the booking is confirmed for what is left, and the Owner is emailed to refund the difference
  if (waiting && status === "CONFIRMED" && paid > owed && (await linkShrunk(o))) {
    const extra = paid - owed;
    await db.update(orders).set({ notes: sql`COALESCE(${orders.notes}, '') || ${`Paid $${(extra / 100).toFixed(2)} more than the total after items were taken off the payment link: refund the difference. `}` }).where(eq(orders.id, orderId));
    await shrunkPaidAlert(orderId, paid, owed, method, ref ?? null).catch((e) => console.error("[shrunk paid alert]", e));
  } else if (waiting && status === "CONFIRMED" && paid > owed && o.taxExempt) {
    // Tax exempt (14:58 deep check V46): a card page opened before Tax exempt was ticked still asked the taxed amount;
    // the booking is confirmed and the Owner is emailed to refund the sales tax
    const extra = paid - owed;
    await db.update(orders).set({ notes: sql`COALESCE(${orders.notes}, '') || ${`Paid $${(extra / 100).toFixed(2)} more than the total (sales tax on a tax exempt order): refund the difference. `}` }).where(eq(orders.id, orderId));
    await shrunkPaidAlert(orderId, paid, owed, method, ref ?? null, "tax").catch((e) => console.error("[tax exempt overpaid alert]", e));
  } else if (waiting && status === "CONFIRMED" && paid > owed) {
    // Deep check Nov 30 15:00 C4: any other payment above the total (an old card page opened before the order got
    // cheaper: an item taken off, a discount or a new price) is noted and the Owner is emailed, never confirmed silently
    const extra = paid - owed;
    await db.update(orders).set({ notes: sql`COALESCE(${orders.notes}, '') || ${`Paid $${(extra / 100).toFixed(2)} more than the total: check it and refund the difference if it was not meant as a tip. `}` }).where(eq(orders.id, orderId));
    await shrunkPaidAlert(orderId, paid, owed, method, ref ?? null, "other").catch((e) => console.error("[overpaid alert]", e));
  }
  if (staffCancelled) await cancelledPaidAlert(orderId, cents, method, ref ?? null).catch((e) => console.error("[cancelled paid alert]", e));
  // Less than the total (Audit C1): the Owner is emailed; the payment record is kept
  else if (shortNote && !staffPartial && !deposit) await underpaidAlert(orderId, paid, owed, method, ref ?? null).catch((e) => console.error("[underpaid alert]", e));
  // B-20: the deposit is kept for the balance reminder (staff and the Owner; nothing is sent to the customer)
  if (deposit && planFirst) await db.insert(schema.auditLog).values({ action: "order.plan_part_confirmed", entityType: "order", entityId: String(orderId), after: { firstPartCents: deposit.cents, paidCents: paid, balanceCents: owed - paid, nextDue: deposit.dueDate, method, ref: ref ?? null } });
  else if (deposit) await db.insert(schema.auditLog).values({ action: "order.deposit_confirmed", entityType: "order", entityId: String(orderId), after: { depositCents: deposit.cents, paidCents: paid, balanceCents: owed - paid, dueDate: deposit.dueDate, method, ref: ref ?? null } });
  if (updated?.status === "CONFIRMED") await (await import("@/lib/units")).assignUnits(orderId);
  // Bookkeeping (Abraham T): every paid booking is recorded as income automatically (rental, delivery, tax, tip).
  const { recordBookingPayment } = await import("@/lib/books");
  await recordBookingPayment(orderId, cents, method, ref, opts.bookDate, opts.book);
  return updated;
}

/** Ideas #3: the customer chose this exact amount for one card on the payment link (paying with several cards). */
async function customerSplitPart(orderId: number, cents: number): Promise<boolean> {
  return (await import("@/lib/pay-extras")).isCustomerSplitPart(orderId, cents);
}
async function splitHoldEnd(): Promise<Date> {
  const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
  return new Date(Date.now() + (await import("@/lib/pay-extras")).splitRule(st).holdMinutes * 60_000);
}
/** Charge card now for this exact amount, started on this order in the last day, as a partial amount (Hark, Nov 29). */
async function staffPartialCharge(orderId: number, cents: number): Promise<boolean> {
  const r = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'order.staff_card_started' AND entity_type = 'order' AND entity_id = ${String(orderId)} AND (after->>'cents')::int = ${cents} AND (after->>'partial') = 'true' AND created_at > now() - interval '24 hours' LIMIT 1`);
  return r.rows.length > 0;
}

/**
 * Before a held phone cart becomes PENDING_PAYMENT (Audit C2, Nov 24, 2026): one locked transaction that re-checks
 * every line, the same locks as reserveInTx (stock group, then product, in id order). The cart's own holds are taken out
 * of the count, then put back day by day, so an expired hold whose unit someone else booked is caught. A taken line is
 * removed from the cart (never charged); the taken lines are returned. Holds that pass are renewed.
 */
export async function recheckHolds(orderIds: number[]): Promise<{ orderId: number; productId: number; eventDate: string; qty: number }[]> {
  if (!orderIds.length) return [];
  const holdMinutes = await phoneHoldMinutes(); // read before the transaction (item 11)
  return db.transaction(async (tx) => {
    const ords = (await tx.select().from(orders).where(and(inArray(orders.id, orderIds), eq(orders.status, "HOLD")))).sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.id - b.id);
    if (!ords.length) return [];
    const lines = await tx.select().from(orderItems).where(inArray(orderItems.orderId, ords.map((o) => o.id)));
    await lockStock(tx, lines.map((l) => l.productId)); // K2: items, groups and laser pools, one id-ordered step
    // Out of the count while checked (now() is the transaction's start time)
    await tx.update(orders).set({ holdExpiresAt: sql`now() - interval '1 second'` }).where(inArray(orders.id, ords.map((o) => o.id)));
    const taken: { orderId: number; productId: number; eventDate: string; qty: number }[] = [];
    const { recheckOrderLines } = await import("@/lib/recheck-lines");
    for (const o of ords) {
      // Back in the count, then its items are put back one at a time, each checked with the ones before it counted
      // (Hark's website list A1: two items sharing the maze or a laser pool never both pass when only one is free)
      await tx.update(orders).set({ holdExpiresAt: minutesFromNow(holdMinutes) }).where(eq(orders.id, o.id));
      const gone = await recheckOrderLines(tx, o);
      for (const l of gone) taken.push({ orderId: o.id, productId: l.productId, eventDate: o.eventDate, qty: l.qty });
      if (gone.length) await recalcSubtotal(tx, o.id);
    }
    return taken;
  });
}

/** Keeps every day of the caller's cart held while they keep going (Audit C2): only holds still active are renewed. */
export async function keepCartHeld(orderIds: number[], opts: { keyPressed?: boolean; waitingForStaff?: boolean } = {}) {
  if (!orderIds.length) return;
  // P30: only a key press starts the hold minutes again (a step with no key leaves the hold as it is). Phone audit
  // (Dec 4, 2026): a caller waiting on hold music for staff cannot press keys, so that wait keeps the cart too
  if (!opts.keyPressed && !opts.waitingForStaff && (await cartHoldP30On())) return;
  const holdMinutes = await phoneHoldMinutes(); // read before any transaction (item 11)
  // Box 30 (Abraham, Nov 24, 2026): while the caller presses keys the cart never runs out, so a key press renews the
  // hold even if its time just passed (as long as it was not released yet); any other step renews only active holds
  await db
    .update(orders)
    // Deep check Nov 30 11:58 B2: never shortens a hold (a cart saved at the Shabbos / Yom Tov cut-off runs until after
    // Yom Tov; the closed greeting's next step must not cut it back to 15 minutes)
    .set({ holdExpiresAt: sql`GREATEST(${orders.holdExpiresAt}, ${minutesFromNow(holdMinutes).toISOString()}::timestamptz)` })
    .where(and(inArray(orders.id, orderIds), eq(orders.status, "HOLD"), sql`${orders.holdExpiresAt} > now()`));
  if (!opts.keyPressed) return;
  // Deep check Nov 29 U40: an ended hold stopped counting, so another customer may have booked its last unit meanwhile.
  // On a key press it comes back only if its items are still free (locked, the whole day checked as one, as S45);
  // otherwise it stays ended (the hold check and the hourly tidy-up handle it). A day that is still free: as before.
  const ended = await db.select().from(orders).where(and(inArray(orders.id, orderIds), eq(orders.status, "HOLD"), sql`${orders.holdExpiresAt} <= now()`));
  if (!ended.length) return;
  const { assertOrderFits, withFitCheck } = await import("@/lib/recheck-lines");
  for (const o of ended) {
    await withFitCheck(db, async (tx) => {
      const lines = await tx.select({ productId: schema.orderItems.productId }).from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id));
      await lockStock(tx, [...new Set(lines.map((l) => l.productId))].sort((x, y) => x - y));
      const [renewed] = await tx
        .update(orders)
        .set({ holdExpiresAt: minutesFromNow(holdMinutes) })
        .where(and(eq(orders.id, o.id), eq(orders.status, "HOLD"), sql`${orders.holdExpiresAt} <= now()`))
        .returning({ id: orders.id });
      if (!renewed) return true; // renewed or released meanwhile
      await assertOrderFits(tx as never, o);
      return true;
    }).catch((e) => console.error("[keep cart held] ended hold", o.id, e));
  }
}

/** Owner email: a payment for less than the order's total (Audit C1, Nov 24, 2026). */
/** Was this order cancelled by staff in Admin (Cancel order), not by an ended hold or an emptied cart? (Audit M1) */
export async function cancelledByStaff(orderId: number): Promise<boolean> {
  const [h] = await db
    .select({ reason: schema.orderStatusHistory.reason, userId: schema.orderStatusHistory.userId })
    .from(schema.orderStatusHistory)
    .where(and(eq(schema.orderStatusHistory.orderId, orderId), eq(schema.orderStatusHistory.toStatus, "CANCELLED")))
    .orderBy(desc(schema.orderStatusHistory.id))
    .limit(1);
  const [a] = await db
    .select({ after: schema.auditLog.after })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, "order.status"), eq(schema.auditLog.entityId, String(orderId))))
    .orderBy(desc(schema.auditLog.id))
    .limit(1);
  if ((a?.after as { status?: string } | null)?.status === "CANCELLED") return true;
  return Boolean(h && h.userId !== null && !/^(Hold ended|Cart emptied|Removed from the cart|Expired)/.test(h.reason ?? ""));
}

async function cancelledPaidAlert(orderId: number, cents: number, method: string, ref: string | null) {
  const { config, BUSINESS_NAME } = await import("@/lib/config");
  const to = config.adminEmail();
  if (!to) return;
  const { sendEmail } = await import("@/lib/notify");
  const n = orderNumber(orderId);
  await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("paid_wrong", 
    to,
    `${BUSINESS_NAME}: payment received on cancelled order #${n}`,
    [`Order #${n} was cancelled by staff, and then a payment of $${(cents / 100).toFixed(2)} arrived.`, `Method: ${method}${ref ? `, reference ${ref}` : ""}.`, "", "The order was NOT brought back. It is marked Needs attention: refund the payment, or re-book the customer.", `${config.baseUrl()}${orderPath(orderId)}`].join("\n"),
  );
}

/** Owner email: a payment on an order that was already paid in full (Hark's backend list 2, Nov 26, 2026). */
/** Deep check 09:00 P2: no items and no services left on the order (every item was taken). */
async function nothingOnOrder(orderId: number): Promise<boolean> {
  const [i] = await db.select({ n: sql<number>`count(*)::int` }).from(orderItems).where(eq(orderItems.orderId, orderId));
  const [v] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.orderServices).where(eq(schema.orderServices.orderId, orderId));
  return !Number(i?.n) && !Number(v?.n);
}

/** Deep check 09:00 P2: "Check availability again" took items off this day's payment link (listed on the group's first day). */
async function linkShrunk(o: { id: number; paymentGroupId: number | null; eventDate: string }): Promise<boolean> {
  const [p] = await db.select({ removed: orders.linkRemoved }).from(orders).where(eq(orders.id, o.paymentGroupId ?? o.id)).limit(1);
  return (p?.removed ?? []).some((r) => r.eventDate === o.eventDate);
}

async function shrunkPaidAlert(orderId: number, paidCents: number, owedCents: number, method: string, ref: string | null, why: "shrunk" | "tax" | "other" = "shrunk") {
  const { config, BUSINESS_NAME } = await import("@/lib/config");
  const to = config.adminEmail();
  if (!to) return;
  const { sendEmail } = await import("@/lib/notify");
  const n = orderNumber(orderId);
  const extra = paidCents - owedCents;
  await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("paid_wrong", 
    to,
    `${BUSINESS_NAME}: order #${n} was paid $${(extra / 100).toFixed(2)} too much`,
    (why === "other"
      ? [`Order #${n} was paid $${(paidCents / 100).toFixed(2)}, but its total is now $${(owedCents / 100).toFixed(2)}: the order probably got cheaper (an item taken off, a discount or a new price) after the customer opened the card page.`, `Method: ${method}${ref ? `, reference ${ref}` : ""}.`, "", `The booking is confirmed. Please check it and refund the difference of $${(extra / 100).toFixed(2)} if it was not meant as a tip (Bookkeeping counts it as a tip until then).`, `${config.baseUrl()}${orderPath(orderId)}`].join("\n")
      : null) ??
    [`Order #${n} was paid $${(paidCents / 100).toFixed(2)}, but its total is now $${(owedCents / 100).toFixed(2)}: some items were taken off its payment link ("Check availability again") before the customer paid the old amount.`, `Method: ${method}${ref ? `, reference ${ref}` : ""}.`, "", `The booking is confirmed for the items left. Please refund the difference of $${(extra / 100).toFixed(2)}.`, `${config.baseUrl()}${orderPath(orderId)}`].join("\n"),
  );
}

export async function overpaidAlert(orderId: number, cents: number, method: string, ref: string | null) {
  const { config, BUSINESS_NAME } = await import("@/lib/config");
  const to = config.adminEmail();
  if (!to) return;
  const { sendEmail } = await import("@/lib/notify");
  const n = orderNumber(orderId);
  await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("paid_wrong", 
    to,
    `${BUSINESS_NAME}: second payment on order #${n}, which was already paid`,
    [`Order #${n} was already paid in full, and another payment of $${(cents / 100).toFixed(2)} came in.`, `Method: ${method}${ref ? `, reference ${ref}` : ""}.`, "", "Please refund the extra payment. The booking was not changed, and the customer was not sent another notice.", `${config.baseUrl()}${orderPath(orderId)}`].join("\n"),
  );
}

async function underpaidAlert(orderId: number, paidCents: number, owedCents: number, method: string, ref: string | null) {
  const { config, BUSINESS_NAME } = await import("@/lib/config");
  const to = config.adminEmail();
  if (!to) return;
  const { sendEmail } = await import("@/lib/notify");
  const n = orderNumber(orderId);
  // Payments deep check Dec 2 item 9 (Admin payLinkAmountCheck, Off = today): a Sola card page payment for less than the
  // link asked: the amount was probably changed on the card page (it can be made read only in Sola's PaymentSITE)
  const st9 = (await (await import("@/lib/settings")).getSettings()) as Record<string, unknown>;
  const changed = method === "sola" && (st9.payLinkAmountCheck === true || st9.payLinkAmountCheck === "true") ? [`The amount was probably changed on Sola's card page: the payment link asked for $${(owedCents / 100).toFixed(2)}. In Sola's PaymentSITE settings the amount can be made read only.`] : [];
  await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("paid_wrong",
    to,
    `${BUSINESS_NAME}: order #${n} paid less than the total`,
    [`Order #${n} received a payment, but the total paid is $${(paidCents / 100).toFixed(2)} of $${(owedCents / 100).toFixed(2)}.`, `Method: ${method}${ref ? `, reference ${ref}` : ""}.`, ...changed, "", "The order was NOT confirmed. It is marked Needs attention.", `${config.baseUrl()}${orderPath(orderId)}`].join("\n"),
  );
}

type FullOrder = NonNullable<Awaited<ReturnType<typeof getOrderWithItems>>>;
const dueOf = (o: FullOrder["order"]) => Math.max(0, balanceDueCents(o)); // decision 88: a refund added back is owed again

/**
 * Orders paid together with one charge (several rental days booked on one call; Abraham, Nov 8, 2026).
 * A single order is its own group. `due` counts only orders still waiting for payment.
 */
/**
 * Paid means paid (Hark's 2nd phone check, A2, Nov 26, 2026): every day of the group has received its full total. A
 * hold that ran out (CANCELLED, nothing paid) has nothing "due" but is NOT paid.
 */
const fullyPaid = (list: FullOrder[]) => list.length > 0 && list.every((x) => (x.order.totalCents ?? x.order.subtotalCents) > 0 && x.order.paidCents >= (x.order.totalCents ?? x.order.subtotalCents));

/**
 * The days a customer is paying for (deep check Nov 27 #24): a day cancelled with nothing paid on it (staff cancelled
 * it, or its hold was released) is not listed on the card page or in the "paid" notices. Never empty: the primary stays
 * when every day is like that.
 */
export function payingDays<T extends { order: { status: string; paidCents: number } }>(days: T[], primary: T): T[] {
  const live = days.filter((d) => !(d.order.status === "CANCELLED" && d.order.paidCents === 0));
  return live.length ? live : [primary];
}

export async function getPaymentGroup(orderId: number): Promise<{ primary: FullOrder; orders: FullOrder[]; due: number; paid: boolean } | null> {
  const first = await getOrderWithItems(orderId);
  if (!first) return null;
  const gid = first.order.paymentGroupId;
  if (!gid) return { primary: first, orders: [first], due: first.order.status === "PENDING_PAYMENT" ? dueOf(first.order) : 0, paid: fullyPaid([first]) };
  const rows = await db.select({ id: orders.id }).from(orders).where(eq(orders.paymentGroupId, gid));
  const list = (await Promise.all(rows.map((r) => getOrderWithItems(r.id)))).filter((x): x is FullOrder => Boolean(x));
  list.sort((a, b) => a.order.eventDate.localeCompare(b.order.eventDate) || a.order.id - b.order.id);
  const primary = list.find((x) => x.order.id === gid) ?? first;
  // a day staff cancelled (and never paid) does not stop the rest of the group counting as paid
  const live = list.filter((x) => !(x.order.status === "CANCELLED" && x.order.paidCents === 0));
  return { primary, orders: list, due: list.filter((x) => x.order.status === "PENDING_PAYMENT").reduce((n, x) => n + dueOf(x.order), 0), paid: fullyPaid(live) };
}

/**
 * One payment for a group: each order gets its own amount due (primary first), any remainder goes to the last one.
 * Idempotent: a repeated Sola notice (same reference) changes nothing. Returns the orders that were updated.
 */
export async function markGroupPaid(orderId: number, cents: number, method: string, ref?: string | null, opts: { bookDate?: string; userId?: number | null } = {}) {
  // Deep check Nov 30 W: a sale found later (Sola sweep, safety net) is booked on the New York day it was charged
  // Books deep check B-45: and who recorded it (the saved card charge)
  const book = { ...(opts.bookDate ? { bookDate: opts.bookDate } : {}), ...(opts.userId !== undefined ? { book: { userId: opts.userId } } : {}) };
  const group = await getPaymentGroup(orderId);
  if (!group) return [];
  if (group.orders.length === 1) {
    const one = await markPaid(orderId, cents, method, ref, book);
    return one ? [one] : [];
  }
  // duplicate webhook (deep check Nov 27 #7: unless the first try stopped halfway; markPaid finishes it then)
  const primaryDone = (x: FullOrder) => !(x.order.status === "PENDING_PAYMENT" || x.order.status === "HOLD" || x.order.status === "CANCELLED");
  const carrying = ref ? group.orders.filter((x) => x.order.solaRefNum === ref) : [];
  if (carrying.length) {
    // Retry after a halfway stop: the days that already carry this payment are finished (status and Books), each with
    // the amount already saved on it; no money is moved again
    const out = [];
    // Deep check 11-28 R5: a day's saved amount can include money from an earlier payment (a deposit, an earlier day's
    // link); only this payment's share is finished and booked, never that earlier money a second time
    const earlierOn = async (id: number) =>
      Number(((await db.execute(sql`SELECT coalesce(sum(CASE WHEN kind = 'refund' THEN -amount_cents ELSE amount_cents END), 0)::int AS n FROM book_entries WHERE order_id = ${id} AND ((kind = 'income' AND source = 'auto') OR kind = 'refund') AND (ref IS NULL OR ref <> ${ref})`)).rows[0] as { n?: number } | undefined)?.n ?? 0);
    const shareOf = new Map<number, number>();
    for (const x of carrying) shareOf.set(x.order.id, Math.max(0, x.order.paidCents - (await earlierOn(x.order.id))));
    for (const x of carrying) if (!primaryDone(x) && (shareOf.get(x.order.id) ?? 0) > 0) {
      const u = await markPaid(x.order.id, shareOf.get(x.order.id)!, method, ref, book);
      if (u) out.push(u);
    }
    // Extra check Pay2: the first try stopped before every day got its share (the first day finished, a later day not):
    // only the money not yet saved under this payment goes on to the days still waiting for it (before, the retry
    // stopped at a finished first day and the later day's money was never recorded)
    const saved = carrying.reduce((n, x) => n + (shareOf.get(x.order.id) ?? 0), 0);
    let rest = cents - saved;
    const waiting = group.orders.filter((x) => x.order.solaRefNum !== ref && (x.order.status === "PENDING_PAYMENT" || x.order.status === "HOLD") && dueOf(x.order) > 0);
    for (let i = 0; i < waiting.length && rest > 0; i++) {
      const pay = i === waiting.length - 1 ? rest : Math.min(rest, dueOf(waiting[i].order));
      rest -= pay;
      const u = await markPaid(waiting[i].order.id, pay, method, ref, book);
      if (u) out.push(u);
    }
    return out;
  }
  // Deep check Nov 29 14:58 V39-1: "Charge card now" on one day of a group charges that day's own balance with that day's
  // invoice; its money goes on that day (it went to the group's waiting days or first day: a paid day showed overpaid,
  // or a waiting day was confirmed with another day's money and its link could be paid again)
  const named = group.orders.find((x) => x.order.id === orderId);
  if (named && named.order.status !== "CANCELLED" && dueOf(named.order) >= cents) {
    const [started] = await db
      .select({ id: schema.auditLog.id })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, "order.staff_card_started"), eq(schema.auditLog.entityType, "order"), eq(schema.auditLog.entityId, String(orderId)), sql`(${schema.auditLog.after}->>'cents')::int = ${cents}`, sql`${schema.auditLog.createdAt} > now() - interval '24 hours'`))
      .limit(1);
    if (started) {
      const one = await markPaid(orderId, cents, method, ref, book);
      return one ? [one] : [];
    }
  }
  // Hark's website list 9 (Nov 26, 2026): the payment goes to the days still waiting for it, never to a day that was
  // cancelled or is already paid (the primary first when it is waiting; nothing waiting: the primary, as before)
  const all = [group.primary, ...group.orders.filter((x) => x.order.id !== group.primary.order.id)];
  // Extra check Pay3: only the days still waiting for payment, the same days the link amount ("due") counted; a confirmed
  // day with a balance (staff added an item) is never paid from a link that did not charge for it
  const open = (x: FullOrder) => (x.order.status === "PENDING_PAYMENT" || x.order.status === "HOLD") && dueOf(x.order) > 0;
  // Deep check Nov 27 #2: when every day's hold ran out (released, paid nothing), the late payment goes to each released
  // day with its own amount, so each day is checked and confirmed on its own (never all of it to the first day while the
  // other days stay cancelled). A day staff cancelled is never one of them.
  // Deep check 06:00 M9: also when some days are still open and others were released (a day added by "Choose this
  // option" holds longer than the old day): the open days are paid first, then each released day with its own amount,
  // so a released day's money is never put on an open day (paid twice, a "tip") while the released day stays cancelled.
  const released: FullOrder[] = [];
  const { holdEnded } = await import("@/lib/late-payment");
  for (const x of all) if (x.order.status === "CANCELLED" && holdEnded(x.order) && dueOf(x.order) > 0 && !(await cancelledByStaff(x.order.id))) released.push(x);
  const ordered = all.some(open) || released.length ? [...all.filter(open), ...released] : [group.primary];
  // B-20 gap (Dec 3, 2026): the balance after a deposit paid by the link (Admin "depositBalanceByLink"): nothing waiting,
  // and a balance card page for exactly this amount was built on this order. Each confirmed day gets its own balance
  // (never all of it on the first day); the days stay confirmed. No such card page (always while the switch is Off): as today.
  if (!all.some(open) && !released.length && (await (await import("@/lib/deposit-balance-link")).balanceLinkStarted(orderId, cents))) {
    const owing = all.filter((x) => x.order.status === "CONFIRMED" && dueOf(x.order) > 0);
    if (owing.length > 1) {
      let rest = cents;
      const out = [];
      for (let i = 0; i < owing.length && rest > 0; i++) {
        const pay = i === owing.length - 1 ? rest : Math.min(rest, dueOf(owing[i].order));
        rest -= pay;
        const u = await markPaid(owing[i].order.id, pay, method, ref, book);
        if (u) out.push(u);
      }
      return out;
    }
    if (owing.length === 1) {
      const one = await markPaid(owing[0].order.id, cents, method, ref, book);
      return one ? [one] : [];
    }
  }
  // Books request B-20 (Dec 3, 2026): deposits active and a payment that covers the deposit of the days it pays but not
  // their full balance (the pay link asked the deposit): each day first gets the part that brings it to its own deposit,
  // then the rest goes on day by day as a full payment does; each day is then confirmed at its deposit (markPaid). Less
  // than the deposit, or depositOn "no" (the default): the allocation below, exactly as today.
  {
    const dr = await import("@/lib/deposit-rules");
    const st = (await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>;
    const plan = dr.depositActive(st) && ordered.length > 1 ? dr.depositPlan(ordered.map((x) => dr.planDay(x.order)), st) : null;
    if (plan && cents >= plan.needCents) {
      const pays = [...plan.needs];
      let rest = cents - plan.needCents;
      for (let i = 0; i < ordered.length && rest > 0; i++) {
        const more = i === ordered.length - 1 ? rest : Math.min(rest, dueOf(ordered[i].order) - pays[i]);
        pays[i] += more;
        rest -= more;
      }
      const out = [];
      for (let i = 0; i < ordered.length; i++) {
        if (pays[i] <= 0) continue;
        const u = await markPaid(ordered[i].order.id, pays[i], method, ref, { ...book, depositCents: plan.thresholds[i] });
        if (u) out.push(u);
      }
      return out;
    }
  }
  let remaining = cents;
  const out = [];
  const short: number[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const o = ordered[i].order;
    const pay = i === ordered.length - 1 ? remaining : Math.min(remaining, dueOf(o));
    remaining -= pay;
    if (pay <= 0 && i > 0) {
      // Hark's payment check (Nov 27, 2026, bug 3): the payment ran out before this day. A day still waiting for
      // payment is never left looking paid or quietly released: it goes to Needs attention (its items stay held) and
      // the Owner is emailed once below. A released day stays as it is.
      if (o.status === "PENDING_PAYMENT" || o.status === "HOLD") short.push(o.id);
      continue;
    }
    const u = await markPaid(o.id, pay, method, ref, book);
    if (u) out.push(u);
  }
  if (short.length) {
    const note = `The payment of $${(cents / 100).toFixed(2)} did not cover this day. `;
    const moved = await db
      .update(orders)
      .set({ status: "NEEDS_ATTENTION", holdExpiresAt: null, updatedAt: new Date(), notes: sql`COALESCE(${orders.notes}, '') || ${note}` })
      .where(and(inArray(orders.id, short), inArray(orders.status, ["PENDING_PAYMENT", "HOLD"])))
      .returning();
    const { explainStatus } = await import("@/lib/status-history");
    for (const m of moved) await explainStatus(m.id, "NEEDS_ATTENTION", note.trim());
    const owed = group.orders.filter((x) => x.order.status !== "CANCELLED" || released.some((r) => r.order.id === x.order.id)).reduce((t, x) => t + (x.order.totalCents ?? x.order.subtotalCents), 0);
    const paidNow = group.orders.reduce((t, x) => t + x.order.paidCents, 0) + cents;
    await underpaidAlert(group.primary.order.id, paidNow, owed, method, ref ?? null).catch((e) => console.error("[underpaid alert]", e));
    out.push(...moved);
  }
  return out;
}

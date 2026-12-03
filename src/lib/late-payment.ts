import { codeSwitch } from "@/lib/code-switches";
import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { lockStock } from "@/lib/stock-lock";
import { db, schema } from "@/lib/db";
import { checkBookable, getUsage, pickupDateFor, usedOn, lastHeldDay, lastCountedDay } from "@/lib/availability";
import { addDays, todayISO } from "@/lib/dates";
import { nearbyDays, nearestSize } from "@/lib/alternatives";
import { dayInfo, nextOpenDay, sameDayOpen } from "@/lib/jewish-calendar";
import { getSettings, linkHoldMinutes } from "@/lib/settings";
import { ensurePriced, repriceGroupWaiting } from "@/lib/order-pricing";
import { config } from "@/lib/config";
import { sendEmail } from "@/lib/notify";
import { orderPath } from "@/lib/order-path";
import * as customerWords from "@/lib/customer-words";

/*
 * Payment links and late payments (Abraham, Nov 13, 2026).
 *
 * The link rule (Abraham, Nov 17, 2026, replacing the earlier one):
 *  - A link holds the rentals 10 minutes after it is sent from the phone (25 after an Admin New booking).
 *  - If the customer opened the link, 4 more minutes when that time runs out (once), then the items are released.
 *  - After the hold ends the link shows "expired" with a "Check availability again" button: if everything is still
 *    free, the same order is held again (database lock, so no one else can take it) and the customer pays.
 *
 * Only the link is built (Abraham, Nov 13: "Only the link."). The late-payment backup is a separate plan he reviews.
 * Every line is Abraham's approved wording (Nov 13, 2026), so it runs on the live site too (LINK_WORDING_APPROVED).
 */
export const LINK_WORDING_APPROVED = true; // Abraham approved every line of the link page, Nov 13, 2026
export const IDLE_MINUTES = 4; // the default of the Admin setting latePaymentClaimMinutes (deep check A-14)
export const CARD_MINUTES = 10; // not read anywhere (the card page time is the link hold settings); kept for older notes
/** Deep check A-14 (Dec 3, 2026): the short hold while a late payment's items are checked, from Admin (default 4). */
export async function lateClaimMinutes(): Promise<number> {
  const v = Number((await (await import("@/lib/settings")).getSettings()).latePaymentClaimMinutes);
  return Number.isInteger(v) && v >= 1 && v <= 30 ? v : IDLE_MINUTES;
}

/** The nearest-options list: its intro line approved by Abraham (Nov 13, 2026), so it runs on the live site too. */
export const OPTIONS_WORDING_APPROVED = true;
export function linkOptionsActive(env: Record<string, string | undefined> = process.env) {
  return codeSwitch("options_wording", OPTIONS_WORDING_APPROVED) || env.VERCEL_ENV !== "production";
}

export function linkRulesActive(env: Record<string, string | undefined> = process.env) {
  return codeSwitch("link_wording", LINK_WORDING_APPROVED) || env.VERCEL_ENV !== "production";
}

const inMinutes = (m: number, now = new Date()) => new Date(now.getTime() + m * 60_000);

type HoldFields = { status: string; holdExpiresAt: Date | null; paidCents: number };

/** The hold behind this order ended (released, or past its end time) and nothing was paid. */
export function holdEnded(o: HoldFields, now = new Date()) {
  if (o.status === "CANCELLED") return o.paidCents === 0;
  if (o.status === "HOLD_EXPIRED") return true; // a staff hold that ran out: its items were free for others (Nov 26, 2026)
  if (o.status === "ON_HOLD") return Boolean(o.holdExpiresAt && o.holdExpiresAt <= now);
  return (o.status === "PENDING_PAYMENT" || o.status === "HOLD") && Boolean(o.holdExpiresAt && o.holdExpiresAt <= now);
}

/**
 * The payment link has expired (deep check Nov 27 #3): a day whose hold ran out. A day staff cancelled on purpose does
 * not count (it is never brought back, A2), so the customer can still pay for the other days.
 */
export async function linkExpired(days: { order: HoldFields & { id: number }; items?: unknown[] }[], now = new Date()): Promise<boolean> {
  const { cancelledByStaff } = await import("@/lib/orders");
  for (const d of days) {
    // Code audit H5: a day emptied by "Check availability again" (every item taken) has nothing to hold again
    if (d.order.status === "CANCELLED" && Array.isArray(d.items) && d.items.length === 0) continue;
    if (holdEnded(d.order, now) && !(d.order.status === "CANCELLED" && (await cancelledByStaff(d.order.id)))) return true;
  }
  return false;
}

/**
 * The payment-link timer (Abraham, Nov 30, 2026, 10:34, 10:38 and 10:39 PM ET, his words): "Once they start the payment
 * process, the timer restarts with 5 minutes more, to give them time to pay easily without pressure. If it is running
 * out of time, give them an option to add 3 minutes more. If you see the payment is declined, add 5 minutes more, so
 * they do not run out between paying." It replaces the one-time 4 minutes on first opening the link. The minutes are
 * Admin settings (Payments): payStartMinutes 5, payAddMinutes 3 (at most payAddMaxUses 2 times per link, offered when
 * payAddWarnMinutes 1 or less is left), payDeclineMinutes 10 (card statuses, Abraham, Dec 2, 2026, 3:01 PM ET: "on a link added 10 minutes"). A decline also gives the add-3 uses back. Every change of
 * the end time is logged on the order. An ended hold is never brought back by any of these.
 */
/** The button's words (Abraham, Nov 30, 2026, 12:19 AM ET, approved; editable on Settings > Wording). */
export const ADD_TIME_WORDS = (min: number) => cw().word("paylink.addTimeButton", { minutes: min });
/**
 * Q17 (Abraham, Dec 1, 2026, 10:54 PM ET): before the customer adds the last extra minutes, a warning that it is the last
 * extra time. Abraham's words approved Dec 1, 2026, 10:56 PM ET ("This is the last time to add 3 minutes."), editable on
 * Settings > Wording; {minutes} is the add-time setting.
 */
export const ADD_TIME_LAST_WARNING_APPROVED = true;
/** The warning shown with the button when only one add is left (null if it were turned off). */
export const addTimeLastWarning = (usesLeft: number, minutes: number, approved = ADD_TIME_LAST_WARNING_APPROVED): string | null => (approved && usesLeft === 1 ? cw().word("paylink.addTimeLastWarning", { minutes }) : null);
// the Wording page's words (loaded by the page with loadWords(); the original words otherwise)
const cw = () => customerWords;
export async function payTimer() {
  const s = (await getSettings()) as Record<string, unknown>;
  const n = (k: string, d: number, lo: number, hi: number) => {
    const v = Math.floor(Number(s[k] ?? d));
    return Number.isFinite(v) && v >= lo && v <= hi ? v : d;
  };
  return { start: n("payStartMinutes", 5, 1, 60), add: n("payAddMinutes", 3, 1, 30), maxUses: n("payAddMaxUses", 2, 0, 10), warn: n("payAddWarnMinutes", 1, 1, 30), decline: n("payDeclineMinutes", 10, 0, 60), buttonOn: s.payAddButtonOn === true || s.payAddButtonOn === "true", eachTime: s.payStartEachTime === true || s.payStartEachTime === "true" };
}
const eastern = (d: Date) => `${d.toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" })} ET`;
async function logHold(ids: number[], action: string, after: Record<string, unknown>) {
  for (const id of ids) await db.insert(schema.auditLog).values({ action, entityType: "order", entityId: String(id), after });
}
/** The days of this link still held and waiting for payment (an ended hold is never brought back). */
async function heldNow(orderIds: number[], now: Date) {
  if (!orderIds.length) return [];
  return db.select().from(schema.orders).where(and(inArray(schema.orders.id, orderIds), eq(schema.orders.status, "PENDING_PAYMENT"), gt(schema.orders.holdExpiresAt, now)));
}

/** The customer opened the payment link: noted (it starts the link's add-3 count), no minutes added any more. */
export async function keepHoldWhileActive(orderIds: number[], now = new Date()) {
  if (!orderIds.length) return;
  await db.update(schema.orders).set({ linkOpenedAt: now }).where(and(inArray(schema.orders.id, orderIds), eq(schema.orders.status, "PENDING_PAYMENT"), gt(schema.orders.holdExpiresAt, now), isNull(schema.orders.linkOpenedAt)));
}

/**
 * Q17 (Abraham, Dec 1, 2026, 10:54 PM ET): each extra is given once per link (since the link was opened), never again when
 * the customer reopens the link or presses again: was it already given on any day of this link?
 */
async function extraGiven(rows: { id: number; linkOpenedAt: Date | null }[], action: string): Promise<boolean> {
  if (!rows.length) return false;
  const ids = rows.map((o) => String(o.id));
  const opened = rows.map((o) => o.linkOpenedAt).filter((d): d is Date => Boolean(d));
  const since = opened.length ? new Date(Math.min(...opened.map((d) => d.getTime()))) : null;
  if (!since) return false; // a link not opened yet (or sent again) has had no extra
  const r = await db.execute(sql`SELECT 1 FROM audit_log WHERE entity_type = 'order' AND action = ${action} AND entity_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) AND created_at >= ${since} LIMIT 1`);
  return r.rows.length > 0;
}

/** Has this link already had its start-paying minutes (Q17: once per link)? The page then leaves out "Once you start paying...". */
export async function cardPageExtraGiven(orderIds: number[], now = new Date()): Promise<boolean> {
  if ((await payTimer()).eachTime) return false; // item 60: given each time, so never "already given"
  return extraGiven(await heldNow(orderIds, now), "order.hold_card_page");
}

/**
 * Payments open question PA-25 (Dec 2, 2026): the hour after Shabbos / Yom Tov ({end}) and the hold's extra minutes.
 * payWindowEndRule "end" (the default, today): {end} wins for every extra. "startOnce": the start-paying minutes may run
 * past {end}, once per link. "addPast": the add-minutes button may run past {end}; the start-paying and declined-card
 * minutes may not.
 */
async function windowEndRule(): Promise<"end" | "startOnce" | "addPast"> {
  const v = ((await getSettings()) as unknown as Record<string, unknown>).payWindowEndRule;
  return v === "startOnce" || v === "addPast" ? v : "end";
}

/** "Agree and pay" pressed (the customer starts paying): the hold restarts at 5 minutes, never shorter than what was left. Once per link (Q17). */
export async function holdForCardPage(orderIds: number[], now = new Date()) {
  const t = await payTimer();
  let rows = await heldNow(orderIds, now);
  const rawCap = await (await import("@/lib/payments-closed")).refusedWindowEnd(orderIds, now);
  // PA-25 (b): once per link past {end} (a second start, with "each time" on, stays inside {end})
  const cap = rawCap && (await windowEndRule()) === "startOnce" && !(await extraGiven(rows, "order.hold_card_page")) ? null : rawCap;
  const start = inMinutes(t.start, now);
  const until = cap && cap < start ? cap : start; // never past the hour after Shabbes / Yom Tov
  const longer = rows.filter((o) => o.holdExpiresAt! < until);
  for (const o of rows) if (!o.linkOpenedAt) await db.update(schema.orders).set({ linkOpenedAt: now }).where(eq(schema.orders.id, o.id));
  rows = rows.map((o) => ({ ...o, linkOpenedAt: o.linkOpenedAt ?? now }));
  // Q17: given once per link; pressing again (after reopening the link) keeps the time actually left. Item 60 (Abraham,
  // Dec 2, 2026): General settings > Holds can make it each time the customer starts paying (off = once, as before)
  if (!rows.length || (!t.eachTime && (await extraGiven(rows, "order.hold_card_page")))) return;
  if (!longer.length) return; // more than the start minutes left: nothing added, so nothing used up
  const primary = orderIds.find((x) => rows.some((o) => o.id === x)) ?? rows[0].id;
  await db.insert(schema.auditLog).values({ action: "order.hold_card_page", entityType: "order", entityId: String(primary), createdAt: now, after: { why: `The customer started paying: ${t.start} minutes, ${t.eachTime ? "each time" : "once per link"}`, until: until.toISOString(), at: eastern(now) } });
  await db.update(schema.orders).set({ holdExpiresAt: until, updatedAt: now }).where(inArray(schema.orders.id, longer.map((o) => o.id)));
  await logHold(longer.map((o) => o.id), "order.hold_extended", { why: `The customer started paying: the hold restarted with ${t.start} minutes`, from: longer[0].holdExpiresAt!.toISOString(), until: until.toISOString(), at: eastern(now) });
}

/** How many times the add-minutes button was used on this link since it was opened (Q17: a decline no longer starts it again). */
async function addsUsed(primary: { id: number; linkOpenedAt: Date | null }, all: number[] = [primary.id]): Promise<number> {
  // Deep check Nov 30 (06:15 merge): every day of the link, so a decline logged on another day of a booking for several
  // days still gives the presses back (Abraham, 10:39 PM ET)
  const ids = [...new Set([primary.id, ...all])].map(String);
  const rows = await db.execute(sql`SELECT action, created_at FROM audit_log WHERE entity_type = 'order' AND entity_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) AND action IN ('order.hold_add_minutes', 'order.hold_add_reset') ORDER BY created_at, id`);
  let used = 0;
  for (const r of rows.rows as { action: string; created_at: string | Date }[]) {
    const at = new Date(r.created_at);
    if (primary.linkOpenedAt && at < primary.linkOpenedAt) continue;
    if (r.action === "order.hold_add_minutes") used += 1;
  }
  return used;
}

/** Is the "add 3 minutes" button offered now? (1 minute or less left, uses left, Abraham's OK of its words.) */
export async function addMinutesOffer(orderIds: number[], now = new Date(), read?: Awaited<ReturnType<typeof heldNow>>): Promise<{ show: boolean; usesLeft: number; until: Date | null; minutes: number }> {
  const t = await payTimer();
  const rows = read ?? (await heldNow(orderIds, now));
  const end = rows.length ? new Date(Math.min(...rows.map((o) => o.holdExpiresAt!.getTime()))) : null;
  const primary = rows.find((o) => o.id === orderIds[0]) ?? rows[0];
  const usesLeft = primary ? Math.max(0, t.maxUses - (await addsUsed(primary, rows.map((o) => o.id)))) : 0;
  // never past the hour after Shabbes / Yom Tov ({end}): the button is not offered when the hold already ends there
  // (PA-25 (c) "addPast": the button may run past {end})
  const cap = (await windowEndRule()) === "addPast" ? null : await (await import("@/lib/payments-closed")).refusedWindowEnd(orderIds, now);
  const show = Boolean(end && end.getTime() - now.getTime() <= t.warn * 60_000 && usesLeft > 0 && !(cap && end >= cap));
  return { show, usesLeft, until: end, minutes: t.add };
}

/** The customer pressed "add 3 minutes": 3 more minutes on every held day of the link, while uses are left. */
export async function addMinutesToHold(orderIds: number[], now = new Date()): Promise<{ ok: boolean; until?: Date; usesLeft?: number }> {
  // Deep check Nov 30 03:00 Z5: the offer and the move read the same rows, and the move and its "used" row are one
  // statement, so a press that passed the check before another press finished can never add 3 more minutes: either it
  // sees the hold end it read (nobody moved it) or it adds nothing
  const rows = await heldNow(orderIds, now);
  const offer = await addMinutesOffer(orderIds, now, rows);
  if (!offer.show) return { ok: false };
  const ids = rows.map((o) => o.id);
  const cap = (await windowEndRule()) === "addPast" ? null : await (await import("@/lib/payments-closed")).refusedWindowEnd(orderIds, now);
  const added = sql`${schema.orders.holdExpiresAt} + make_interval(mins => ${offer.minutes})`;
  const primary = rows.find((o) => o.id === orderIds[0]) ?? rows[0];
  const plus = new Date(offer.until!.getTime() + offer.minutes * 60_000);
  const until = cap && cap < plus ? cap : plus;
  const after = { why: `The customer added ${offer.minutes} minutes`, until: until.toISOString(), usesLeft: offer.usesLeft - 1, orders: ids, at: eastern(now) };
  const won = await db.execute(sql`
    WITH moved AS (
      UPDATE orders SET hold_expires_at = ${cap ? sql`LEAST(${added}, ${cap})` : added}, updated_at = ${now}
      WHERE id = ${primary.id} AND hold_expires_at = ${primary.holdExpiresAt!}
      RETURNING id
    )
    INSERT INTO audit_log (action, entity_type, entity_id, created_at, after)
    SELECT 'order.hold_add_minutes', 'order', ${String(primary.id)}, ${now}, ${JSON.stringify(after)}::jsonb FROM moved
    RETURNING id`);
  if (!won.rows.length) return { ok: false };
  const others = ids.filter((x) => x !== primary.id);
  if (others.length) await db.update(schema.orders).set({ holdExpiresAt: cap ? sql`LEAST(${added}, ${cap})` : added, updatedAt: now }).where(inArray(schema.orders.id, others));
  for (const id of others) await db.insert(schema.auditLog).values({ action: "order.hold_extended", entityType: "order", entityId: String(id), after: { why: `The customer added ${offer.minutes} minutes`, until: until.toISOString(), at: eastern(now) } });
  return { ok: true, until, usesLeft: offer.usesLeft - 1 };
}

/**
 * A declined card (Sola's notice): 5 more minutes on the hold right away. Q17 (Abraham, Dec 1, 2026, 10:54 PM ET): once
 * per link (a second decline, or the same notice again, adds nothing), and the add-3 count does not start again. A hold
 * that already ended is not brought back.
 */
export async function holdAfterDecline(orderIds: number[], solaRef: string | null, now = new Date()) {
  // Q19 (Abraham, Dec 1, 2026, 11:05 PM ET): a decline after the Shabbos / Yom Tov cut-off adds no extra minutes
  if (await (await import("@/lib/payments-closed")).paymentsClosed(now)) return;
  const t = await payTimer();
  const rows = await heldNow(orderIds, now);
  if (!rows.length || t.decline <= 0) return;
  if (solaRef) {
    const seen = await db.execute(sql`SELECT 1 FROM audit_log WHERE action = 'order.hold_add_reset' AND after->>'solaRef' = ${solaRef} LIMIT 1`);
    if (seen.rows.length) return;
  }
  if (await extraGiven(rows, "order.hold_add_reset")) return; // Q17: once per link
  const ids = rows.map((o) => o.id);
  const opened = rows.map((o) => o.linkOpenedAt).filter((d): d is Date => Boolean(d));
  const since = opened.length ? new Date(Math.min(...opened.map((d) => d.getTime()))) : null;
  const cap = await (await import("@/lib/payments-closed")).refusedWindowEnd(orderIds, now);
  const plus = sql`${schema.orders.holdExpiresAt} + make_interval(mins => ${t.decline})`;
  // Deep check Nov 30 (06:15 merge): the same declined notice twice at the same moment adds the minutes once (the first
  // day is moved only if nobody moved it first)
  const lead = rows[0];
  const primary = orderIds.find((id) => ids.includes(id)) ?? ids[0];
  // Deep check Nov 30 03:00 Z6: the move, the once-per-reference check and the reset row are one statement, so a second
  // copy of the same declined notice (at the same moment or a little later) never adds the minutes again
  const reset = { why: `The card was declined: ${t.decline} more minutes, once per link`, solaRef, at: eastern(now) };
  const won = await db.execute(sql`
    WITH moved AS (
      UPDATE orders SET hold_expires_at = ${cap ? sql`LEAST(${plus}, ${cap})` : plus}, updated_at = ${now}
      WHERE id = ${lead.id} AND hold_expires_at = ${lead.holdExpiresAt!}
        ${solaRef ? sql`AND NOT EXISTS (SELECT 1 FROM audit_log WHERE action = 'order.hold_add_reset' AND after->>'solaRef' = ${solaRef})` : sql``}
        AND NOT EXISTS (SELECT 1 FROM audit_log WHERE action = 'order.hold_add_reset' AND entity_type = 'order' AND entity_id IN (${sql.join(ids.map((i) => sql`${String(i)}`), sql`, `)}) ${since ? sql`AND created_at >= ${since}` : sql`AND FALSE`})
      RETURNING id
    )
    INSERT INTO audit_log (action, entity_type, entity_id, created_at, after)
    SELECT 'order.hold_add_reset', 'order', ${String(primary)}, ${now}, ${JSON.stringify(reset)}::jsonb FROM moved
    RETURNING id`);
  if (!won.rows.length) return;
  const rest = ids.filter((x) => x !== lead.id);
  if (rest.length) await db.update(schema.orders).set({ holdExpiresAt: cap ? sql`LEAST(${plus}, ${cap})` : plus, updatedAt: now }).where(inArray(schema.orders.id, rest));
  const [after] = await db.select({ until: schema.orders.holdExpiresAt }).from(schema.orders).where(eq(schema.orders.id, ids[0]));
  await logHold(ids, "order.hold_extended", { why: `The card was declined: ${t.decline} more minutes`, until: after?.until?.toISOString() ?? null, solaRef, at: eastern(now) });
}

/**
 * "Check availability again" (Abraham, Nov 13, 2026): every item that's still free is held again; any item someone
 * else booked is taken out of the order and listed (linkRemoved) so the customer can pick the nearest option for it.
 * Runs in one transaction with the products locked, so the phone line, another link or Admin can't take the items at
 * the same moment. `primaryId` is the order the link opens; the removed items are kept on it.
 */
export async function holdAgain(orderIds: number[], primaryId = orderIds[0], now = new Date()): Promise<{ held: number[]; removed: number }> {
  // The Admin hold settings (handoff, Nov 26, 2026: "Check availability again" used fixed 25 and 10 minutes; the
  // settings' defaults are the same 25 and 10, so nothing changes until the Owner changes them)
  const { linkHoldMinutes } = await import("@/lib/settings");
  const holdFor = { admin: await linkHoldMinutes("admin"), phone: await linkHoldMinutes("phone"), website: null as number | null };
  // read before the transaction (one connection in tests; nothing outside it may wait on it)
  const cal = await getSettings();
  const { websiteLinkHold, holdMinutesFor } = await import("@/lib/pay-alternatives");
  holdFor.website = websiteLinkHold(cal as never); // Y23: blank (default) = null, the phone hold as today
  const { recheckOrderLines } = await import("@/lib/recheck-lines");
  // Hark's website list A2 (Nov 26, 2026): an order staff cancelled in Admin is never brought back by the link
  const { cancelledByStaff } = await import("@/lib/orders");
  const staffCancelled = new Set<number>();
  for (const id of orderIds) if (await cancelledByStaff(id)) staffCancelled.add(id);
  // Deep check Nov 30 03:00 Z26: never held past the hour after Shabbes / Yom Tov ({end}), like the other timer steps (Y2)
  const cap = await (await import("@/lib/payments-closed")).refusedWindowEnd(orderIds, now);
  const capped = (d: Date) => (cap && cap < d ? cap : d);
  return db.transaction(async (tx) => {
    // Main's CR-11 audit (Dec 3, 2026): the order row(s) locked BEFORE the stock, the same order as Edit Order, so no deadlock
    const rows = await tx.select().from(schema.orders).where(inArray(schema.orders.id, orderIds)).orderBy(asc(schema.orders.id)).for("update");
    const ended = rows.filter((o) => holdEnded(o, now) && !staffCancelled.has(o.id));
    if (!ended.length) return { held: rows.map((o) => o.id), removed: 0 }; // still held (or cancelled by staff): nothing to do
    const items = await tx.select().from(schema.orderItems).where(inArray(schema.orderItems.orderId, ended.map((o) => o.id)));
    const pids = [...new Set(items.map((i) => i.productId))].sort((a, b) => a - b);
    // Code audit L9 (Nov 24, 2026): items sharing one unit (the maze group) are locked as a whole group first, in id
    // order, like a phone booking, so a late payment and a new booking can never both take the shared unit
    await lockStock(tx, pids); // K2 (deep check 06:00 M48): items, groups and laser pools, one id-ordered step
    const removed: { productId: number; qty: number; eventDate: string; name: string }[] = [];
    const today = todayISO(now);
    for (const o of ended) {
      // the order counts again first, so its items are checked together, one after another (Hark's website list A1:
      // two items sharing the maze or a laser pool can't both pass when only one is free)
      await tx.update(schema.orders).set({ status: "PENDING_PAYMENT", holdExpiresAt: capped(inMinutes(holdMinutesFor(o, holdFor, linkHoldKindOf(o)), now)) }).where(eq(schema.orders.id, o.id));
      // Hark's website list A3: a day that has passed, or a phone booking on a day we are closed, is never held again
      // Extra check HT2 (Nov 27, 2026): and a phone booking for today after the same-day cut-off (3:30 PM, chatzos on
      // Friday and Erev Yom Tov, both in Admin), like the phone itself and the options list
      // Main session, Nov 30: a Mutze Shabbos Saturday the phone books (closed by day, booked at night, picked up
      // Sunday) is a bookable day here too, like on the phone; its same-day cut-off still applies
      const { phoneMutzeSaturday } = await import("@/lib/mutze-price");
      const openDay = nextOpenDay(o.eventDate, cal) === o.eventDate || phoneMutzeSaturday(o.eventDate, cal as never, (iso) => dayInfo(iso, cal).closed);
      const badDay =
        o.eventDate < today ||
        (linkHoldKindOf(o) === "phone" && (!openDay || !sameDayOpen(o.eventDate, now, cal as never)));
      const gone = badDay ? items.filter((x) => x.orderId === o.id) : await recheckOrderLines(tx, o);
      if (badDay) await tx.delete(schema.orderItems).where(eq(schema.orderItems.orderId, o.id));
      for (const i of gone) {
        const [p] = await tx.select({ name: schema.products.name }).from(schema.products).where(eq(schema.products.id, i.productId)).limit(1);
        removed.push({ productId: i.productId, qty: i.qty, eventDate: o.eventDate, name: p?.name ?? "Item" });
      }
      await tx
        .update(schema.orders)
        .set({
          subtotalCents: sql`COALESCE((SELECT SUM(qty * unit_price_cents) FROM order_items WHERE order_id = ${o.id}), 0)`,
          totalCents: null, // re-priced below
          updatedAt: now,
        })
        .where(eq(schema.orders.id, o.id));
      // Code audit H5 (Nov 24, 2026): every item was taken, so nothing is left to pay for. The day is cancelled (never
      // waiting for payment with only delivery and tax on it); the removed items stay listed for the options.
      const [left] = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id));
      const [svc] = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.orderServices).where(eq(schema.orderServices.orderId, o.id));
      if (!left?.n && !svc?.n)
        await tx
          .update(schema.orders)
          .set({ status: "CANCELLED", holdExpiresAt: null, deliveryFeeCents: 0, taxCents: 0, totalCents: 0, notes: sql`COALESCE(${schema.orders.notes}, '') || ${"All items were taken by other bookings after the link expired; nothing left to pay. "}` })
          .where(eq(schema.orders.id, o.id));
    }
    if (removed.length) {
      const [primary] = await tx.select().from(schema.orders).where(eq(schema.orders.id, primaryId)).limit(1);
      await tx.update(schema.orders).set({ linkRemoved: [...(primary?.linkRemoved ?? []), ...removed] }).where(eq(schema.orders.id, primaryId));
    }
    return { held: rows.map((o) => o.id), removed: removed.length };
  }).then(async (r) => {
    // an emptied day (H5) is cancelled above and is not priced again
    for (const id of orderIds) {
      const [o] = await db.select({ status: schema.orders.status }).from(schema.orders).where(eq(schema.orders.id, id)).limit(1);
      if (o?.status !== "CANCELLED") await ensurePriced(id);
    }
    // Deep check Nov 30 21:00 E1 / E2: a day held again (or emptied and cancelled) moves the booking's one delivery
    // charge: its waiting, unpaid days are priced again together, so only the first live day carries it
    await repriceGroupWaiting(orderIds);
    return r;
  });
}

/** The link page wording, approved by Abraham (Nov 13, 2026). */
export const LINK_TEXT = {
  // Abraham's approved words (Nov 13 and Nov 18, 2026), editable on Settings > Wording ("Payment link page")
  get expiredTitle() {
    return cw().word("paylink.expiredTitle");
  },
  expiredBody: (n: number) => cw().word(n === 1 ? "paylink.expiredBodyOne" : "paylink.expiredBodyMany"),
  get checkButton() {
    return cw().word("paylink.checkButton");
  },
  // 10 minutes for a phone order, 25 for an Admin link
  heldAgain: (min: number) => cw().word("paylink.heldAgain", { minutes: min }),
  gone: (n: number) => cw().word(n === 1 ? "paylink.goneOne" : "paylink.goneMany"),
  get goneCall() {
    return cw().word("paylink.goneCall");
  },
  // The nearest options (same as the phone line offers)
  get optionsIntro() {
    return cw().word("paylink.optionsIntro");
  },
  // this link's own hold minutes (phone 10, staff and Admin 25); Abraham, Nov 30, 2026, 12:19 AM ET: the start-paying words
  // Q17: reopening shows the time actually left; once the start-paying minutes were given, that sentence is left out
  cardNote: (min: number, startMin = 5, startPayingLeft = true) => (startPayingLeft ? `${cw().word("paylink.holdNote", { minutes: min })} ${cw().word("paylink.startPaying", { minutes: startMin })}` : cw().word("paylink.holdNote", { minutes: min })),
};

/** Which hold this order's payment link has: the one that sent it, else by how it was booked. */
export function linkHoldKindOf(o: { linkHoldKind?: string | null; channel?: string | null }): "phone" | "admin" {
  if (o.linkHoldKind === "phone" || o.linkHoldKind === "admin") return o.linkHoldKind;
  return o.channel === "POS" ? "admin" : "phone"; // as before: New booking 25, everything else the phone hold
}


export type LinkOption = { kind: "bigger" | "smaller" | "before" | "after"; productId: number; name: string; date: string; priceCents: number };
export type RemovedWithOptions = { index: number; name: string; qty: number; eventDate: string; options: LinkOption[] };

/**
 * For each item taken out of the link: the nearest free options, the same the phone offers (one size bigger or
 * smaller the same day, the same item the day before / after, else the nearest open days).
 */
export async function removedWithOptions(primaryId: number): Promise<RemovedWithOptions[]> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, primaryId)).limit(1);
  if (!o?.linkRemoved?.length) return [];
  const cal = await getSettings();
  const out: RemovedWithOptions[] = [];
  for (const [index, r] of o.linkRemoved.entries()) {
    const [p] = await db.select().from(schema.products).where(eq(schema.products.id, r.productId)).limit(1);
    const options: LinkOption[] = [];
    if (p) {
      const [big, small, days] = await Promise.all([nearestSize(p, r.eventDate, 1, cal), nearestSize(p, r.eventDate, -1, cal), nearbyDays(p, r.eventDate, cal)]);
      if (big) options.push({ kind: "bigger", productId: big.id, name: big.name, date: r.eventDate, priceCents: big.priceCents });
      if (small) options.push({ kind: "smaller", productId: small.id, name: small.name, date: r.eventDate, priceCents: small.priceCents });
      if (days.before) options.push({ kind: "before", productId: p.id, name: p.name, date: days.before, priceCents: p.priceCents });
      if (days.after) options.push({ kind: "after", productId: p.id, name: p.name, date: days.after, priceCents: p.priceCents });
    }
    out.push({ index, name: r.name, qty: r.qty, eventDate: r.eventDate, options });
  }
  return out;
}

/**
 * The customer tapped an option for one removed item: only an option the server itself offers is accepted. In one
 * locked transaction the item is added to the order for that day (or that order moves to the new day when it has
 * nothing else, or a new order joins the same payment), held again, and everything is re-priced before paying.
 */
export async function chooseLinkOption(primaryId: number, index: number, productId: number, date: string, now = new Date()): Promise<boolean> {
  if ((await import("@/lib/preview-write-guard")).previewRefuses(`chooseLinkOption #${primaryId}`)) return false; // WF-4
  const entry = (await removedWithOptions(primaryId)).find((r) => r.index === index);
  if (!entry?.options.some((x) => x.productId === productId && x.date === date)) return false;
  const cal = await getSettings();
  const pickup = pickupDateFor(date, cal);
  const touched = new Set<number>();
  // The Admin hold settings (Hark's review H7, Nov 26, 2026): not fixed 25 and 10 minutes
  const { websiteLinkHold, holdMinutesFor } = await import("@/lib/pay-alternatives");
  const holdFor = { phone: await linkHoldMinutes("phone"), admin: await linkHoldMinutes("admin"), website: websiteLinkHold(cal as never) }; // Y23
  // Hark's website list A2 (Nov 26, 2026): an order staff cancelled in Admin is never brought back by the link
  const { cancelledByStaff } = await import("@/lib/orders");
  if (await cancelledByStaff(primaryId)) return false;
  // Hark's website list A3: never a day that has passed
  if (date < todayISO(now)) return false;
  // Deep check Nov 30 03:00 Z26: the new day's hold never runs past the hour after Shabbes / Yom Tov ({end}) either
  const cap = await (await import("@/lib/payments-closed")).refusedWindowEnd([primaryId], now);
  const ok = await db.transaction(async (tx) => {
    // Deep check Nov 28 S6: the order row is locked and the taken item must still be the one the customer tapped, so a
    // double tap (or a second tab) never adds the item twice or takes another taken item off the list.
    // Main's CR-11 audit (Dec 3, 2026): the order is locked BEFORE the stock, the same order as Edit Order
    // (editOrderItemsInTx), so a link tap and a staff edit of the same order never stop each other with a deadlock
    const [primary] = await tx.select().from(schema.orders).where(eq(schema.orders.id, primaryId)).limit(1).for("update");
    // the whole unit group (maze, laser pools) is locked, as for a phone booking
    await lockStock(tx, [productId]); // K2: with the laser pools too
    const [p] = await tx.select().from(schema.products).where(eq(schema.products.id, productId)).limit(1);
    if (!p?.active || !primary) return false;
    const still = (primary.linkRemoved ?? [])[index];
    if (!still || still.name !== entry.name || still.qty !== entry.qty || still.eventDate !== entry.eventDate) return false;
    const holdMin = holdMinutesFor(primary, holdFor, linkHoldKindOf(primary)); // the hold of the link that was sent (Nov 26, 2026)
    if ((await checkBookable(p.id, p.quantity, date, tx, pickup)) < entry.qty) return false;
    const groupIds = primary.paymentGroupId
      ? (await tx.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.paymentGroupId, primary.paymentGroupId))).map((r) => r.id)
      : [primary.id];
    const group = await tx.select().from(schema.orders).where(inArray(schema.orders.id, groupIds));
    const counts = async (id: number) => (await tx.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id))).length;
    // 1. an order of this payment for that day; 2. the removed item's own order if it has nothing left; 3. a new one
    let target = group.find((g) => g.eventDate === date && g.status === "PENDING_PAYMENT");
    // Deep check 09:00 P4: that day's hold has ended (its other items no longer counted, someone may have booked them):
    // never held again here unchecked; "Check availability again" checks the whole day first
    if (target && holdEnded(target, now)) return false;
    if (!target) {
      const own = group.find((g) => g.eventDate === entry.eventDate);
      if (own && (await counts(own.id)) === 0) {
        await tx.update(schema.orders).set({ eventDate: date, pickupDate: pickup }).where(eq(schema.orders.id, own.id));
        target = { ...own, eventDate: date, pickupDate: pickup };
      }
    }
    if (!target) {
      const gid = primary.paymentGroupId ?? primary.id;
      if (!primary.paymentGroupId) await tx.update(schema.orders).set({ paymentGroupId: gid }).where(eq(schema.orders.id, primary.id));
      const [created] = await tx
        .insert(schema.orders)
        .values({ status: "PENDING_PAYMENT", channel: primary.channel, eventDate: date, pickupDate: pickup, customerId: primary.customerId, deliveryAddress: primary.deliveryAddress, paymentGroupId: gid, holdExpiresAt: cap && cap < inMinutes(holdMin, now) ? cap : inMinutes(holdMin, now), callSid: primary.callSid })
        .returning();
      target = created;
    }
    // Deep check 06:00 M52: laser sets are saved one line per set (as the phone and New booking save them), so every
    // third set's half price and the delivery item count work the same; other items keep one line with the quantity
    const [cat] = p.categoryId ? await tx.select({ name: schema.categories.name }).from(schema.categories).where(eq(schema.categories.id, p.categoryId)).limit(1) : [];
    if (/laser/i.test(cat?.name ?? "")) {
      for (let n = 0; n < entry.qty; n++) await tx.insert(schema.orderItems).values({ orderId: target.id, productId: p.id, qty: 1, unitPriceCents: p.priceCents });
    } else {
      const [same] = await tx.select().from(schema.orderItems).where(and(eq(schema.orderItems.orderId, target.id), eq(schema.orderItems.productId, p.id)));
      if (same) await tx.update(schema.orderItems).set({ qty: same.qty + entry.qty }).where(eq(schema.orderItems.id, same.id));
      else await tx.insert(schema.orderItems).values({ orderId: target.id, productId: p.id, qty: entry.qty, unitPriceCents: p.priceCents });
    }
    await tx
      .update(schema.orders)
      .set({
        status: "PENDING_PAYMENT",
        // Deep check Nov 30 17:58 D4 (Z26 leftover): never past the end of the hour after Shabbos / Yom Tov
        holdExpiresAt: cap && cap < inMinutes(holdMin, now) ? cap : inMinutes(holdMin, now),
        subtotalCents: sql`COALESCE((SELECT SUM(qty * unit_price_cents) FROM order_items WHERE order_id = ${target.id}), 0)`,
        totalCents: null,
        updatedAt: now,
        notes: sql`COALESCE(${schema.orders.notes}, '') || ${`Chose ${p.name} on ${date} on the payment link (instead of ${entry.name} on ${entry.eventDate}). `}`,
      })
      .where(eq(schema.orders.id, target.id));
    const left = (primary.linkRemoved ?? []).filter((_, i) => i !== index);
    await tx.update(schema.orders).set({ linkRemoved: left }).where(eq(schema.orders.id, primaryId));
    touched.add(target.id);
    // Deep check Nov 27 #12: one delivery charge per booking. The booking's days still waiting with nothing paid are
    // priced again together, so a new (or earlier) first day carries the one charge and the old first day loses it
    const gidNow = target.paymentGroupId ?? primary.paymentGroupId;
    if (gidNow) {
      const again = await tx
        .update(schema.orders)
        .set({ totalCents: null })
        .where(and(eq(schema.orders.paymentGroupId, gidNow), eq(schema.orders.status, "PENDING_PAYMENT"), eq(schema.orders.paidCents, 0)))
        .returning({ id: schema.orders.id });
      for (const r of again) touched.add(r.id);
    }
    return true;
  });
  // in date order, so the first day is priced (and takes the delivery charge) with every day of the booking known
  const touchedRows = touched.size ? await db.select({ id: schema.orders.id, d: schema.orders.eventDate }).from(schema.orders).where(inArray(schema.orders.id, [...touched])) : [];
  for (const r of touchedRows.sort((a, b) => a.d.localeCompare(b.d) || a.id - b.id)) await ensurePriced(r.id);
  return ok;
}

/*
 * Late payment backup (Abraham, Nov 13, 2026: "build it as planned"). Money that arrives after the hold ended:
 *  - items still free: the order confirms by itself, and the Owner gets an email;
 *  - items taken by someone else: "Needs staff attention", never confirmed by itself; the Owner gets an email,
 *    and the customer gets Abraham's email below.
 */
export const LATE_EMAIL_APPROVED = true; // Abraham approved the wording, Nov 13, 2026
export const LATE_EMAIL = {
  subject: (num: string) => `Hup Up Attractions order #${num}: please call us`,
  // Abraham's wording, Nov 13, 2026 (approved), every word spelled out per his rule
  body: (num: string) =>
    `Thank you, we received your payment for order #${num}. Your hold ended just before it went through, so our team needs to check your booking. Please call customer service at (845) 777-7585, extension 3, and we will take care of it. If it is not available anymore, we will give you another option to book.\n\nHup Up Attractions`,
};

/**
 * A late payment's stock check (deep check Nov 27 #4), the same as "Check availability again" (A1): the whole order is
 * checked as one in a locked transaction (stock group, then product, in id order), so two items sharing one unit (maze,
 * laser pools) can never both pass when only one is free. When it fits, the order counts again right away (a short hold)
 * so nobody can take the units before the payment confirms it; when it does not, nothing changes.
 */
export async function claimIfStillFree(orderId: number, now = new Date()): Promise<boolean> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return false;
  const { assertOrderFits, withFitCheck } = await import("@/lib/recheck-lines");
  const claimMin = await lateClaimMinutes();
  return withFitCheck(db, async (tx) => {
    // Main's CR-11 audit (Dec 3, 2026): the order row(s) locked BEFORE the stock, the same order as Edit Order, so no deadlock
    await tx.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.id, orderId)).for("update");
    const lines = await tx.select({ productId: schema.orderItems.productId }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    const pids = [...new Set(lines.map((l) => l.productId))].sort((a, b) => a - b);
    await lockStock(tx, pids); // K2 (deep check 06:00 M48): items, groups and laser pools, one id-ordered step
    if (!lines.length) return true;
    // the order counts while its lines are checked one after another
    await tx.update(schema.orders).set({ status: "PENDING_PAYMENT", holdExpiresAt: inMinutes(claimMin, now) }).where(eq(schema.orders.id, orderId));
    await assertOrderFits(tx, o);
    return true;
  });
}

/** Q24: orders whose late payment the 1-hour hang-up check reports to the Owner itself (one email, not two). */
export const ownLateEmail = new Set<number>();

/** After a late payment was recorded: the Owner's email, and the customer's when the items were taken. */
export async function handleLatePayment(orderId: number, cents: number, method: string, stillFree: boolean, env: Record<string, string | undefined> = process.env) {
  const { orderNumber, getOrderWithItems } = await import("@/lib/orders");
  const num = orderNumber(orderId);
  const to = config.adminEmail();
  if (to && !ownLateEmail.has(orderId))
    await (await import("@/lib/owner-alert-routes")).ownerAlertEmail("late_payment", 
      to,
      stillFree ? `Hup Up Attractions: late payment on order #${num} (confirmed)` : `Hup Up Attractions: late payment on order #${num} needs staff attention`,
      `A payment of $${(cents / 100).toFixed(2)} (${method}) arrived after the hold on order #${num} had ended.\n\n` +
        (stillFree
          ? "The items were still free on those days, so the order was confirmed by itself. Nothing else to do."
          : "Some items are no longer free on those days (another customer booked them). The order is not confirmed and is marked Needs staff attention. Please call the customer about another date or item, or a refund.") +
        `\n\n${config.baseUrl()}${orderPath(orderId)}`,
    ).catch((e) => console.error("[late payment] owner email failed:", e));
  if (!stillFree && (codeSwitch("late_email", LATE_EMAIL_APPROVED) || env.VERCEL_ENV !== "production")) {
    const full = await getOrderWithItems(orderId);
    if (full?.customer?.email) await sendEmail(full.customer.email, LATE_EMAIL.subject(num), LATE_EMAIL.body(num), [], { hold: "latePayment" }).catch(() => null);
  }
}

const maxISO = (a: string, b: string) => (a > b ? a : b);

/**
 * For a "Needs staff attention" order (its own claim counts while it waits): are its items free again, meaning no
 * day is booked past the stock with this order included?
 */
export async function attentionItemsFree(orderId: number, exec: Pick<typeof db, "execute" | "select"> = db): Promise<boolean> {
  const [o] = await exec.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return false;
  const items = await exec.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  // Nov 24, 2026: the order holds its units from the event day through the day before pickup (WF-19 blockPickupDay On:
  // through the pickup day, as getUsage counted it)
  const usage = await getUsage(o.eventDate, maxISO(lastHeldDay(o.eventDate, o.pickupDate), o.pickupDate ?? o.eventDate), items.map((i) => i.productId), exec);
  const last = lastCountedDay(usage, o.eventDate, o.pickupDate);
  for (const i of items) {
    const [p] = await exec.select().from(schema.products).where(eq(schema.products.id, i.productId)).limit(1);
    if (!p) return false;
    for (let d = o.eventDate; d <= last; d = addDays(d, 1)) if (usedOn(usage, i.productId, d) > p.quantity) return false;
  }
  return true;
}

/** Staff confirm a "Needs staff attention" order once its items are free again (checked here, with the stock locked). */
export async function confirmAttentionOrder(orderId: number): Promise<boolean> {
  const { assertOrderFits, withFitCheck } = await import("@/lib/recheck-lines");
  const ok = await withFitCheck(db, async (tx) => {
    // Main's CR-11 audit (Dec 3, 2026): the order row(s) locked BEFORE the stock, the same order as Edit Order, so no deadlock
    const [o] = await tx.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1).for("update");
    if (!o || o.status !== "NEEDS_ATTENTION") return false;
    const items = await tx.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
    // the items and their shared groups locked in id order, like a phone booking
    await lockStock(tx, items.map((i) => i.productId)); // K2: items, groups and laser pools, one id-ordered step
    // Hark's Admin list 4 and 12 (Nov 26, 2026): the whole order is checked (the maze group and laser pools too)
    await assertOrderFits(tx, o);
    await tx.update(schema.orders).set({ status: "CONFIRMED", holdExpiresAt: null, updatedAt: new Date() }).where(eq(schema.orders.id, orderId));
    return true;
  });
  // Admin list 12: a confirmed order gets its units (as New booking does)
  if (ok) await (await import("@/lib/units")).assignUnits(orderId, { quiet: true }).catch(() => undefined);
  return ok;
}

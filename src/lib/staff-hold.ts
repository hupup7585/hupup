import { and, eq, inArray, lte, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Staff hold (Abraham, Nov 26, 2026, 11:19 PM ET, his words: "add me a option on the website only to mark a order on
 * hold for a custom time, how long it will be on hold. And as long its on hold it will not go out and not go back to
 * stock. Just on hold. Till it's booked. Or the hold is finished."). Admin only (never the phone).
 *
 * - Status ON_HOLD with its end time in hold_expires_at. While it is on hold the items and days are reserved for
 *   everyone (website, phone, staff: availability counts it until the end time), it is not on the delivery list or the
 *   driver screen, and it is never sent out.
 * - It ends when it is booked (Confirmed, or paid) and becomes a normal booking, or when the time is up: status
 *   HOLD_EXPIRED ("Hold expired"), the items go back to stock, nothing is deleted, the change is in the audit log.
 * - Staff can extend, shorten or release it early.
 * - Separate from the automatic cart holds (HOLD) and the payment-link holds (PENDING_PAYMENT).
 */
export const STAFF_HOLD_EXPLAIN =
  "Put on hold keeps this order's items and days reserved for the time you choose. While it is on hold nobody can book them (website, phone or staff), it is not on the delivery list or the driver screen, and it does not go out. It ends when you book it (Confirmed or paid), or when the time is up: then it shows Hold expired and the items are free again. Nothing is deleted. You can extend it, shorten it or release it early.";

/** Longest hold staff can set (a safety limit, so a typo can't hold items for years): the default of the Owner's setting
 * staffHoldMaxDays (All settings, settings plan step 4). */
export const MAX_HOLD_DAYS = 90;

/** The Owner's longest hold in days (1 to 365; the default 90 when the setting is empty or odd). */
export async function maxHoldDays(): Promise<number> {
  const { getSettings } = await import("@/lib/settings");
  const n = Number((await getSettings()).staffHoldMaxDays);
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : MAX_HOLD_DAYS;
}

export class HoldError extends Error {}

/** "On hold until Sunday, November 29th, 6:00 PM" (Eastern time). */
export function holdUntilLabel(end: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).formatToParts(end);
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
  const day = Number(p("day"));
  const suffix = day % 100 >= 11 && day % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[day % 10] ?? "th";
  return `On hold until ${p("weekday")}, ${p("month")} ${day}${suffix}, ${p("hour")}:${p("minute")} ${p("dayPeriod")}`;
}

/**
 * The hold's end from the form: a length (amount and minutes, hours or days) or an exact date and time in Eastern
 * time. Must be in the future and at most the Owner's longest hold (staffHoldMaxDays, 90 days at first) away.
 */
export async function holdEndFrom(input: { amount?: string | null; unit?: string | null; date?: string | null; time?: string | null }, now = new Date()): Promise<Date> {
  let end: Date;
  if (input.date?.trim()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date.trim()) || !/^\d{1,2}:\d{2}$/.test((input.time ?? "").trim())) throw new HoldError("Choose the date and the time the hold ends.");
    const { easternToDate } = await import("@/lib/sola-phonepay");
    end = easternToDate(`${input.date.trim()} ${(input.time ?? "").trim()}`);
    if (Number.isNaN(end.getTime())) throw new HoldError("Choose the date and the time the hold ends.");
  } else {
    const n = Number(String(input.amount ?? "").trim());
    const unit = String(input.unit ?? "");
    const per = unit === "minutes" ? 60_000 : unit === "hours" ? 3_600_000 : unit === "days" ? 86_400_000 : 0;
    if (!per || !Number.isInteger(n) || n < 1) throw new HoldError("Type how long to hold it (a whole number) and choose minutes, hours or days, or pick an exact end date and time.");
    end = new Date(now.getTime() + n * per);
  }
  if (end.getTime() <= now.getTime()) throw new HoldError("The end of the hold must be later than now.");
  const max = await maxHoldDays();
  if (end.getTime() > now.getTime() + max * 86_400_000) throw new HoldError(`A hold can be at most ${max} days.`);
  return end;
}

/** Is this order on a staff hold right now (not yet ended)? */
export const activeHold = (o: { status: string; holdExpiresAt: Date | null }, now = new Date()) => o.status === "ON_HOLD" && Boolean(o.holdExpiresAt && o.holdExpiresAt > now);

class NoFit extends Error {}

/**
 * Put an order on hold until `end`. From an order that is not reserved now (cancelled, hold expired, a cart or link
 * hold) the whole order is checked again under the stock locks (shared maze group and laser pools counted together),
 * and nothing changes if it no longer fits. Paid, confirmed, delivered or picked-up orders can't be put on hold.
 */
export async function putOnHold(orderId: number, end: Date, userId: number | null): Promise<{ ok: boolean; message: string }> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found." };
  if (["CONFIRMED", "DELIVERED", "PICKED_UP", "NEEDS_ATTENTION"].includes(o.status)) return { ok: false, message: "This order is already booked, so it can't be put on hold." };
  if (o.paidCents > 0) return { ok: false, message: "Money was already paid on this order, so it can't be put on hold." };
  if (activeHold(o)) return changeHoldEnd(orderId, end, userId);
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  if (!items.length) return { ok: false, message: "This order has no items to hold." };
  const ids = [...new Set(items.map((i) => i.productId))].sort((a, b) => a - b);
  let problem: string | null = null;
  try {
    await db.transaction(async (tx) => {
      // the items, their shared groups and the laser pools locked in one id-ordered step, like every booking (K2)
      const { lockStock } = await import("@/lib/stock-lock");
      await lockStock(tx as never, ids);
      await tx.update(schema.orders).set({ status: "ON_HOLD", holdExpiresAt: end, linkHoldKind: null, updatedAt: new Date() }).where(eq(schema.orders.id, orderId));
      const { recheckOrderLines } = await import("@/lib/recheck-lines");
      const out = await recheckOrderLines(tx as never, o);
      if (out.length) {
        const names = await tx.select({ id: schema.products.id, name: schema.products.name }).from(schema.products).where(inArray(schema.products.id, out.map((l) => l.productId)));
        problem = `Not put on hold: ${[...new Set(names.map((n) => n.name))].join(", ")} ${names.length === 1 ? "is" : "are"} no longer free for these days.`;
        throw new NoFit();
      }
    });
  } catch (e) {
    if (!(e instanceof NoFit)) throw e;
  }
  if (problem) return { ok: false, message: problem };
  await explain(orderId, "ON_HOLD", `Put on hold by staff until ${holdUntilLabel(end).replace(/^On hold until /, "")}`, userId);
  await db.insert(schema.auditLog).values({ userId, action: "order.staff_hold", entityType: "order", entityId: String(orderId), before: { status: o.status, holdExpiresAt: o.holdExpiresAt }, after: { status: "ON_HOLD", holdExpiresAt: end } });
  return { ok: true, message: `${holdUntilLabel(end)}.` };
}

/** Extend or shorten a hold that is still on (a new end in the future). */
export async function changeHoldEnd(orderId: number, end: Date, userId: number | null): Promise<{ ok: boolean; message: string }> {
  const [o] = await db
    .update(schema.orders)
    .set({ holdExpiresAt: end, updatedAt: new Date() })
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.status, "ON_HOLD"), sql`${schema.orders.holdExpiresAt} > now()`))
    .returning({ id: schema.orders.id });
  if (!o) return { ok: false, message: "This hold has already ended. Put it on hold again instead." };
  await db.insert(schema.auditLog).values({ userId, action: "order.staff_hold_changed", entityType: "order", entityId: String(orderId), after: { holdExpiresAt: end } });
  return { ok: true, message: `Changed. ${holdUntilLabel(end)}.` };
}

/** Release a hold early: Hold expired now, the items free again (kept on record). */
export async function releaseHold(orderId: number, userId: number | null): Promise<{ ok: boolean; message: string }> {
  const [o] = await db
    .update(schema.orders)
    .set({ status: "HOLD_EXPIRED", holdExpiresAt: new Date(), updatedAt: new Date() })
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.status, "ON_HOLD")))
    .returning({ id: schema.orders.id });
  if (!o) return { ok: false, message: "This order is not on hold." };
  await explain(orderId, "HOLD_EXPIRED", "Hold released early by staff", userId);
  await db.insert(schema.auditLog).values({ userId, action: "order.staff_hold_released", entityType: "order", entityId: String(orderId), after: { status: "HOLD_EXPIRED" } });
  return { ok: true, message: "Released. The items are free again; the order is kept as Hold expired." };
}

/**
 * Holds whose time is up become Hold expired (the items were already free at the end time: availability stops
 * counting them then). Also a payment link sent from a hold that ran out unpaid. Run by the scheduled jobs and when
 * staff open the orders. Never deletes anything; each one is in the audit log.
 */
export async function expireStaffHolds(now = new Date()): Promise<number> {
  const ended = () =>
    and(
      lte(schema.orders.holdExpiresAt, now),
      eq(schema.orders.paidCents, 0),
      sql`(${schema.orders.status} = 'ON_HOLD' OR (${schema.orders.status} = 'PENDING_PAYMENT' AND ${schema.orders.linkHoldKind} = 'staff_hold'))`,
    );
  // Order 1094 (Nov 29, 2026): a staff hold with a payment link or card page out is checked in Sola's own report first;
  // an approved sale is recorded instead of ending the hold (src/lib/sola-confirm.ts)
  // Card statuses (Dec 2, 2026): a staff hold marked Card Approved (Sola returned approved) is checked too, never just ended
  const linked = (await db.select({ id: schema.orders.id, status: schema.orders.status, result: schema.orders.paymentResult }).from(schema.orders).where(ended())).filter((o) => o.status === "PENDING_PAYMENT" || o.result === "card_approved").map((o) => o.id);
  const { settleBeforeRelease } = await import("@/lib/sola-confirm");
  const settled = await settleBeforeRelease(linked, "before the staff hold ended");
  const skip = [...settled.recorded, ...settled.kept];
  const done = await db
    .update(schema.orders)
    .set({ status: "HOLD_EXPIRED", updatedAt: now })
    .where(skip.length ? and(ended(), notInArray(schema.orders.id, skip)) : ended())
    .returning({ id: schema.orders.id });
  for (const r of done) {
    await explain(r.id, "HOLD_EXPIRED", "Hold time is up: the items are free again");
    await db.insert(schema.auditLog).values({ action: "order.staff_hold_expired", entityType: "order", entityId: String(r.id), after: { status: "HOLD_EXPIRED" } });
  }
  return done.length;
}

async function explain(orderId: number, to: string, reason: string, userId: number | null = null) {
  const { explainStatus } = await import("@/lib/status-history");
  await explainStatus(orderId, to, reason, userId).catch(() => undefined);
}

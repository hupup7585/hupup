import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/*
 * Main proof CR-B51 (Complete Rental p8 §6.1: "recurring bookings"; checklist A295 "recurring orders (weekly or
 * monthly repeat)"). Staff repeat one order on other dates (every week or every month, or dates they pick). Each repeat
 * is its own order with the same items, customer and address, made through the same locked booking step (never more
 * than the stock), as a staff hold until the end time staff choose, so nothing is charged and nothing is sent; staff
 * confirm each one as usual. Owner switch recurringOrdersOn, Off to start: refused (today).
 *
 * Deep check (Abraham, Dec 3, 2026, 4:25 PM ET): every repeat date gets the same day rules as New Booking. No booking on
 * Shabbos or Yom Tov; Purim and Tisha B'Av closed (the calendar settings); Erev Shabbos and Erev Yom Tov close at
 * chatzos (or the closing time the calendar settings give), so a repeat whose delivery starts at or after it is
 * skipped; the staff Mutze Shabbos exception only when the order being repeated is itself a Mutze Shabbos order. A
 * closed date is skipped with its reason (never called "not free"). Refused while booking is closed for Shabbos or Yom
 * Tov right now (bookingLock), the same as New Booking.
 */
export const MAX_REPEATS = 26;

/** The dates of a repeat: every week or every month after `from`, `count` times (whole calendar days). */
export function repeatDates(from: string, every: "week" | "month", count: number): string[] {
  const out: string[] = [];
  const n = Math.min(MAX_REPEATS, Math.max(0, Math.floor(count)));
  const [y, m, d] = from.split("-").map(Number);
  for (let i = 1; i <= n; i++) {
    const t = every === "week" ? new Date(Date.UTC(y, m - 1, d + 7 * i, 12)) : new Date(Date.UTC(y, m - 1 + i, d, 12));
    // a month without that day (the 31st) is skipped, never moved
    if (every === "month" && t.getUTCDate() !== d) continue;
    out.push(t.toISOString().slice(0, 10));
  }
  return out;
}

/** Minutes after midnight the delivery starts ("2:30 PM", "14:00", "9–12", "1-4"); 9:00 AM when not written. */
export function deliveryStartMinutes(t: string | null | undefined): number {
  const m = String(t ?? "").match(/(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/i);
  if (!m) return 9 * 60;
  let h = Number(m[1]) % 24;
  const min = Number(m[2] ?? 0);
  const ap = (m[3] ?? "").toLowerCase();
  if (ap.startsWith("p") && h < 12) h += 12;
  else if (ap.startsWith("a") && h === 12) h = 0;
  else if (!ap && h >= 1 && h <= 7) h += 12; // "1-4" is the afternoon
  return h * 60 + min;
}
const nyMinutes = (d: Date) => {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  return Number(p.find((x) => x.type === "hour")?.value ?? 0) * 60 + Number(p.find((x) => x.type === "minute")?.value ?? 0);
};

export type RepeatDay = { ok: true; pickupDate?: string; deliveryTime?: string | null } | { ok: false; reason: string };
/** The day rules of New Booking for one repeat date (settings = the calendar settings). */
export async function repeatDayCheck(date: string, deliveryTime: string | null, sourceIsMutze: boolean, s: Record<string, unknown>): Promise<RepeatDay> {
  const { checkEventDate, dayInfo } = await import("@/lib/jewish-calendar");
  const { writtenShabbos } = await import("@/lib/written-shabbos");
  const check = checkEventDate(date, s as never);
  if (!check.ok) {
    if (sourceIsMutze) {
      const { staffMutze } = await import("@/lib/staff-mutze");
      const mz = staffMutze(date, s as never);
      if (mz.ok) return { ok: true, pickupDate: mz.pickupDate, deliveryTime };
    }
    return { ok: false, reason: writtenShabbos(`closed: ${check.day.reason ?? "closed day"}`) };
  }
  const day = dayInfo(date, s as never);
  if (day.closesAt && deliveryStartMinutes(deliveryTime) >= nyMinutes(day.closesAt)) return { ok: false, reason: writtenShabbos(`closed: ${day.closesAtLabel ?? "the day closes early"}, and this delivery is later`) };
  return { ok: true, pickupDate: check.suggestedPickup ?? undefined, deliveryTime };
}

export type RepeatResult = { ok: boolean; message: string; made: { date: string; orderId: number }[]; taken: string[]; skipped: { date: string; reason: string }[] };

export async function repeatOrder(orderId: number, dates: string[], end: Date, userId: number | null, opts: { now?: Date; settings?: Record<string, unknown> } = {}): Promise<RepeatResult> {
  const s = opts.settings ?? ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  const none = { made: [] as { date: string; orderId: number }[], taken: [] as string[], skipped: [] as { date: string; reason: string }[] };
  if (s.recurringOrdersOn !== true && s.recurringOrdersOn !== "true") return { ok: false, message: "Repeat orders are off. The Owner turns them on in Settings.", ...none };
  {
    // Abraham, Nov 14, 2026: no booking on Shabbos or Yom Tov (the same lock as New Booking)
    const { bookingLock } = await import("@/lib/jewish-calendar");
    const lock = bookingLock(opts.now ?? (await import("@/lib/clock")).calendarNow(), s as never);
    const { writtenShabbos } = await import("@/lib/written-shabbos");
    if (lock.locked) return { ok: false, message: writtenShabbos(`Booking is closed on ${lock.reason}. It opens again after ${lock.reason}.`), ...none };
  }
  const list = [...new Set(dates)].filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(`${x}T12:00:00Z`))).sort();
  if (!list.length || list.length > MAX_REPEATS) return { ok: false, message: `Pick 1 to ${MAX_REPEATS} dates.`, ...none };
  if (!(end instanceof Date) || Number.isNaN(end.getTime()) || end <= new Date()) return { ok: false, message: "The end of the hold must be later than now.", ...none };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) return { ok: false, message: "Order not found.", ...none };
  const items = await db.select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  if (!items.length) return { ok: false, message: "This order has no items to repeat.", ...none };
  const [c] = o.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const { createOrderWithItems } = await import("@/lib/services/orders");
  const { todayISO } = await import("@/lib/dates");
  const today = todayISO(opts.now ?? new Date());
  const sourceIsMutze = new Date(`${o.eventDate}T12:00:00Z`).getUTCDay() === 6;
  const made: { date: string; orderId: number }[] = [];
  const taken: string[] = [];
  const skipped: { date: string; reason: string }[] = [];
  for (const date of list) {
    if (date <= today) {
      skipped.push({ date, reason: "today or a past day" });
      continue;
    }
    const day = await repeatDayCheck(date, o.deliveryTime, sourceIsMutze, s);
    if (!day.ok) {
      skipped.push({ date, reason: day.reason });
      continue;
    }
    const r = await createOrderWithItems({ items, eventDate: date, channel: "POS", status: "ON_HOLD", holdExpiresAt: end, customer: c ? { name: c.name ?? "Customer", phone: c.phone, email: c.email, address: c.address } : undefined, deliveryAddress: o.deliveryAddress, deliveryTime: o.deliveryTime, notes: `Repeat of order ${orderId}`, ...(day.pickupDate ? { pickupDate: day.pickupDate } : {}) });
    if (r.ok) made.push({ date, orderId: r.orderId });
    else {
      taken.push(date);
      skipped.push({ date, reason: "not free" });
    }
  }
  await db.insert(schema.auditLog).values({ userId, action: "order.repeated", entityType: "order", entityId: String(orderId), after: { made, skipped, holdUntil: end.toISOString() } });
  const skipText = skipped.map((x) => `${x.date} (${x.reason})`).join(", ");
  return { ok: made.length > 0, message: `${made.length} repeat${made.length === 1 ? "" : "s"} held${skipped.length ? `; skipped: ${skipText}` : ""}.`, made, taken, skipped };
}

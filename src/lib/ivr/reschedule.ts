/*
 * Phone idea #5, reschedule by phone (Hark for Abraham, Dec 4, 2026, 11:05 AM ET, built off). NEEDS ABRAHAM'S APPROVAL
 * (customer self-service on an order: rule 7 of the ideas file). From the order status (P-A), key 6 lets the caller
 * type a new date; the same booking rules decide (an open, bookable day inside the phone booking window, every item on
 * the order free then, the order's own items counting as free where the days overlap). Admin "phoneReschedule":
 * "off" (today), "request" (nothing on the order changes: staff get the request and confirm it with the caller) or
 * "move" (the order moves now; its prices stay as booked, staff are told). Admin "phoneRescheduleMinDays": no change
 * closer than this many days before the order day (2 to start). Admin "phoneRescheduleAlert": how staff hear about it
 * ("email", free; "text", about $0.0083 a text; "both"). Only booked orders not yet delivered. Every line is a draft.
 */
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { checkBookable, pickupDateFor } from "@/lib/services/availability";
import { checkEventDate, localISO, sameDayOpen } from "@/lib/jewish-calendar";
import { calendarNow } from "@/lib/clock";
import { lastPhoneDate } from "@/lib/ivr/parse";

export const RS_LINES = ["rs_option", "rs_enter", "rs_free", "rs_not_free", "rs_requested", "rs_moved"] as const;
export const RS_STATUSES = ["CONFIRMED", "PENDING_PAYMENT"] as const;

export function rescheduleMode(s: Record<string, unknown>): "off" | "request" | "move" {
  const v = String(s.phoneReschedule ?? "off");
  return v === "request" || v === "move" ? v : "off";
}
export function minDays(s: Record<string, unknown>) {
  const n = Math.round(Number(s.phoneRescheduleMinDays ?? 2));
  return Number.isFinite(n) && n >= 0 && n <= 30 ? n : 2;
}
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** This order may be moved by phone now (booked, not delivered, far enough ahead). */
export function canReschedule(o: { status: string; eventDate: string }, s: Record<string, unknown>, today = localISO(calendarNow())): boolean {
  return rescheduleMode(s) !== "off" && (RS_STATUSES as readonly string[]).includes(o.status) && o.eventDate >= addDays(today, minDays(s));
}

export type RsCheck = { ok: true; pickup: string } | { ok: false; reason: "same" | "closed" | "too_soon" | "taken" | "gone" };

/** Whether the whole order would be free on `to`, by the booking rules. */
export async function rescheduleCheck(orderId: number, to: string, s: Record<string, unknown>): Promise<RsCheck> {
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o || !canReschedule(o, s)) return { ok: false, reason: "gone" };
  if (to === o.eventDate) return { ok: false, reason: "same" };
  const today = localISO(calendarNow());
  if (to < addDays(today, minDays(s))) return { ok: false, reason: "too_soon" };
  if (to > lastPhoneDate(today) || !checkEventDate(to, s as never).ok || !sameDayOpen(to, calendarNow(), s as never)) return { ok: false, reason: "closed" };
  const pickup = pickupDateFor(to, s as never);
  const overlap = o.eventDate <= pickup && to <= o.pickupDate;
  const items = await db.select({ productId: schema.orderItems.productId, qty: schema.orderItems.qty }).from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  const need = new Map<number, number>();
  for (const i of items) need.set(i.productId, (need.get(i.productId) ?? 0) + i.qty);
  for (const [pid, qty] of need) {
    const [p] = await db.select({ quantity: schema.products.quantity }).from(schema.products).where(eq(schema.products.id, pid)).limit(1);
    const free = p ? (await checkBookable(pid, p.quantity, to, db, pickup)) + (overlap ? qty : 0) : 0;
    if (free < qty) return { ok: false, reason: "taken" };
  }
  return { ok: true, pickup };
}

/** "move": the order's days change now (checked again first; prices stay as booked). */
export async function moveOrder(orderId: number, to: string, s: Record<string, unknown>): Promise<{ ok: boolean; from?: string }> {
  const c = await rescheduleCheck(orderId, to, s);
  if (!c.ok) return { ok: false };
  const [o] = await db.select({ eventDate: schema.orders.eventDate }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  const r = await db.update(schema.orders).set({ eventDate: to, pickupDate: c.pickup } as never)
    .where(and(eq(schema.orders.id, orderId), eq(schema.orders.eventDate, o.eventDate), inArray(schema.orders.status, [...RS_STATUSES]))).returning({ id: schema.orders.id });
  return { ok: r.length === 1, from: o.eventDate };
}

/** Staff are told (email free; text about $0.0083). */
export async function alertStaff(text: string, s: Record<string, unknown>, callSid: string) {
  const how = String(s.phoneRescheduleAlert ?? "email");
  const { config, BUSINESS_NAME } = await import("@/lib/config");
  const { sendEmail, sendSms } = await import("@/lib/notify");
  if ((how === "text" || how === "both") && config.adminPhone()) await sendSms(config.adminPhone(), text, { kind: "system", event: "owner_alert", callSid }).catch(() => undefined);
  if ((how === "email" || how === "both") && config.adminEmail()) await sendEmail(config.adminEmail(), `${BUSINESS_NAME}: order date change by phone`, text).catch(() => undefined);
}

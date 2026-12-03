import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addDays, isValidISO, todayISO } from "@/lib/dates";
import { orderNumber } from "@/lib/order-number";

/**
 * Weather day tools (deep check A-18, Abraham, Dec 2, 2026, 8:40 PM ET). Off by default (weatherToolsOn).
 * Calendar > Weather Day lists a day's bookings; staff choose per order:
 * - Move to another day: the same items and length on the new day, with the stock check; units booked again.
 * - Credit for later (storeCreditOn, Owner): a store credit for the customer up to what they paid; tracked per customer
 *   and shown on their page, New booking's customer and the order page until marked used. Nothing is charged or
 *   refunded by itself: using it is recorded by staff (a Store credit payment method can be added in Payment Methods).
 * - Refund: only through the order page's existing refund (Owner), for the exact amount; the list links there.
 * - A message to the customer: only the Owner's approved words (weatherWordsApproved), draft until then.
 * Every step is logged (Activity and the order's history).
 */
// audit (Dec 3, 2026): a booking staff put On Hold is on the day too (it holds its items), so it is listed and can be moved
export const LIVE_STATUSES = ["CONFIRMED", "PENDING_PAYMENT", "NEEDS_ATTENTION", "HOLD", "ON_HOLD"] as const;

export type WeatherSettings = { weatherToolsOn?: unknown; storeCreditOn?: unknown; weatherWordsDraft?: unknown; weatherWordsApproved?: unknown };
export const weatherOn = (st: WeatherSettings) => st.weatherToolsOn === true;
export const creditOn = (st: WeatherSettings) => st.storeCreditOn === true;
/** The approved customer words, or null (draft: no message is sent). */
export function weatherWords(st: WeatherSettings): string | null {
  const w = String(st.weatherWordsDraft ?? "").trim();
  return st.weatherWordsApproved === true && w ? w : null;
}

export async function weatherDayOrders(day: string) {
  if (!isValidISO(day)) return [];
  const rows = await db.select().from(schema.orders).where(and(eq(schema.orders.eventDate, day), inArray(schema.orders.status, [...LIVE_STATUSES])));
  const custIds = [...new Set(rows.map((r) => r.customerId).filter((x): x is number => Boolean(x)))];
  const custs = custIds.length ? await db.select({ id: schema.customers.id, name: schema.customers.name, phone: schema.customers.phone }).from(schema.customers).where(inArray(schema.customers.id, custIds)) : [];
  return rows.sort((a, b) => a.id - b.id).map((o) => ({ order: o, customer: custs.find((c) => c.id === o.customerId) ?? null }));
}

type R = { ok: boolean; message: string };

/** Move an order to another day: the same items and rental length, stock checked; units booked again. */
export async function moveForWeather(orderId: number, newDay: string, who: { userId: number | null; name: string }): Promise<R> {
  if (!isValidISO(newDay) || newDay < todayISO()) return { ok: false, message: "Choose a day from today on." };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o || !(LIVE_STATUSES as readonly string[]).includes(o.status)) return { ok: false, message: "That order can't be moved (cancelled or done)." };
  if (newDay === o.eventDate) return { ok: false, message: "That is the same day." };
  // Main's CR-11 audit (Dec 3, 2026): the same rule as Edit Order: a day of a booking over several days (one payment)
  // keeps its date, since moving it could land on another day of the same booking
  if (o.paymentGroupId) return { ok: false, message: "Not moved. This day is booked together with other days (one payment), so its date can't be moved here. The order was not changed." };
  const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, orderId));
  const qty = new Map<number, number>();
  for (const l of lines) qty.set(l.productId, (qty.get(l.productId) ?? 0) + l.qty);
  const length = o.pickupDate ? Math.max(0, Math.round((Date.parse(o.pickupDate) - Date.parse(o.eventDate)) / 86400000)) : 1;
  const { editOrderItems } = await import("@/lib/services/orders");
  const r = await editOrderItems(orderId, { items: [...qty].map(([productId, n]) => ({ productId, qty: n })), eventDate: newDay, pickupDate: addDays(newDay, length), history: { by: who.userId, via: "admin", skip: (await import("@/lib/order-field-history")).KEPT_BY_WEATHER_MOVE } });
  if (!r.ok) return { ok: false, message: r.reason === "unavailable" ? `Not moved. Not enough units free on ${newDay}. The order was not changed.` : "Not moved. The order was not changed." };
  const units = await import("@/lib/units");
  if (units.holdsUnits(o)) {
    await units.releaseUnits(orderId);
    await units.assignUnits(orderId, { quiet: true });
  }
  await db.insert(schema.orderStatusHistory).values({ orderId, fromStatus: null, toStatus: o.status, userId: who.userId, reason: `Moved for weather from ${o.eventDate} to ${newDay} by ${who.name}` });
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "order.weather_moved", entityType: "order", entityId: String(orderId), before: { eventDate: o.eventDate, pickupDate: o.pickupDate }, after: { eventDate: newDay, pickupDate: addDays(newDay, length) } });
  return { ok: true, message: `Order number ${orderNumber(orderId)} moved to ${newDay}.` };
}

/** The customer's store credit: given minus used (cents), with each entry. */
export async function creditOf(customerId: number) {
  const rows = (await db.execute(sql`SELECT action, after, created_at::text AS at FROM audit_log WHERE entity_type = 'customer' AND entity_id = ${String(customerId)} AND action IN ('customer.store_credit', 'customer.store_credit_used') ORDER BY created_at, id`)).rows as { action: string; after: unknown; at: string }[];
  const list = rows.map((r) => {
    const a = (typeof r.after === "string" ? JSON.parse(r.after) : r.after) as { cents?: number; orderId?: number; note?: string };
    return { used: r.action.endsWith("_used"), cents: Number(a?.cents ?? 0), orderId: a?.orderId ?? null, note: a?.note ?? "", at: r.at };
  });
  const balanceCents = list.reduce((t, e) => t + (e.used ? -e.cents : e.cents), 0);
  return { balanceCents: Math.max(0, balanceCents), entries: list };
}

const toCents = (v: string) => {
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return String(v).trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};

/** Credit for later: up to what the customer paid on this order (less refunds and credit already given for it). */
export async function giveCredit(orderId: number, amount: string, who: { userId: number | null; name: string }): Promise<R> {
  const cents = toCents(amount);
  if (!cents) return { ok: false, message: "Type the credit amount." };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o?.customerId) return { ok: false, message: "This order has no customer to give credit to." };
  const given = (await creditOf(o.customerId)).entries.filter((e) => !e.used && e.orderId === orderId).reduce((t, e) => t + e.cents, 0);
  const room = Math.max(0, (o.paidCents ?? 0) - (o.refundedCents ?? 0) - given);
  if (cents > room) return { ok: false, message: `The credit can be up to $${(room / 100).toFixed(2)} (paid on this order, less refunds and credit already given).` };
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "customer.store_credit", entityType: "customer", entityId: String(o.customerId), after: { cents, orderId, note: "Weather day" } });
  await db.insert(schema.orderStatusHistory).values({ orderId, fromStatus: null, toStatus: o.status, userId: who.userId, reason: `Store credit $${(cents / 100).toFixed(2)} given for weather by ${who.name} (nothing refunded)` });
  return { ok: true, message: `Store credit of $${(cents / 100).toFixed(2)} saved for the customer.` };
}

/** Staff mark credit as used on a later order (after recording it as a payment there). */
export async function useCredit(customerId: number, amount: string, orderId: number | null, who: { userId: number | null }): Promise<R> {
  const cents = toCents(amount);
  if (!cents) return { ok: false, message: "Type the amount used." };
  const { balanceCents } = await creditOf(customerId);
  if (cents > balanceCents) return { ok: false, message: `Only $${(balanceCents / 100).toFixed(2)} store credit is left.` };
  await db.insert(schema.auditLog).values({ userId: who.userId, action: "customer.store_credit_used", entityType: "customer", entityId: String(customerId), after: { cents, orderId, note: "Used" } });
  return { ok: true, message: `Marked $${(cents / 100).toFixed(2)} store credit as used.` };
}

/** A message to the customer with the approved words only (none while draft). */
export async function weatherMessage(orderId: number, st: WeatherSettings, userId: number | null): Promise<R> {
  const words = weatherWords(st);
  if (!words) return { ok: false, message: "The weather message words are not approved yet, so nothing was sent." };
  const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  const [c] = o?.customerId ? await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId)).limit(1) : [];
  const phone = o?.textPhone || c?.phone;
  if (!o || !phone) return { ok: false, message: "No phone number on this order." };
  const r = await (await import("@/lib/notify")).sendOrderText({ phone, email: c?.email ?? null, subject: "Hup Up Attractions", body: words, orderId, customerId: o.customerId, userId, event: "weather_day" });
  await db.insert(schema.auditLog).values({ userId, action: "order.weather_message", entityType: "order", entityId: String(orderId), after: { result: r.message } });
  return { ok: r.texted || r.emailed, message: r.message };
}

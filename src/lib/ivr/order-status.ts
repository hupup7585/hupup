/*
 * P-A (Hark for Abraham, Dec 4, 2026, 11:00 AM ET, approved): order status by the caller's number. When the caller's
 * number matches an upcoming or recent order, the main menu offers "For your order status, press {key}." It reads the
 * order date, the items, the delivery time window, paid or the amount owed, and whether the safety rules (the Terms)
 * are signed. More than one order: the nearest first, then the next. Admin "phoneOrderStatus" (off); every line is a
 * draft until Abraham approves its words.
 */
import { and, asc, desc, eq, gte, inArray, lt } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { calendarNow } from "@/lib/clock";
import { localISO } from "@/lib/jewish-calendar";
import { getOrderWithItems } from "@/lib/services/orders";
import { paidSummary } from "@/lib/paid-summary";

/** Booked orders whose day is today or later (never a cart, a staff hold or a cancelled order). */
export const STATUS_UPCOMING = ["CONFIRMED", "PENDING_PAYMENT", "DELIVERED"] as const;
/** Recent orders (day in the last few days, Admin "phoneOrderStatusRecentDays") may also be picked up already. */
export const STATUS_RECENT = [...STATUS_UPCOMING, "PICKED_UP"] as const;

/** Every line the order status reads; the feature runs only once all of them are approved. */
export const ORDER_STATUS_LINES = [
  "order_status_offer",
  "order_status_order",
  "order_status_window",
  "order_status_window_from",
  "order_status_paid",
  "order_status_owed",
  "order_status_signed",
  "order_status_not_signed",
  "order_status_options",
  "order_status_next_option",
] as const;
export type OrderStatusLine = (typeof ORDER_STATUS_LINES)[number];

/** The keys the offer may use: 5 (today's order info key) or pound (only while no extensions use it). */
export const ORDER_STATUS_KEYS = ["5", "#"] as const;
export const orderStatusKey = (s: Record<string, unknown>) => (String(s.phoneOrderStatusKey ?? "5") === "#" ? "#" : "5");
export const spokenKey = (k: string) => (k === "#" ? "pound" : k);

export const recentDays = (s: Record<string, unknown>) => {
  const n = Math.round(Number(s.phoneOrderStatusRecentDays ?? 3));
  return Number.isFinite(n) && n >= 0 && n <= 30 ? n : 3;
};

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * The caller's orders by phone number: upcoming first (nearest day first), then recent ones (latest day first). A
 * hidden number, or a number with no customer, has none.
 */
export async function callerStatusOrderIds(phone: string | null, s: Record<string, unknown>): Promise<number[]> {
  if (!phone) return [];
  const [c] = await db.select({ id: schema.customers.id }).from(schema.customers).where(eq(schema.customers.phone, phone)).limit(1);
  if (!c) return [];
  const today = localISO(calendarNow());
  const up = await db.select({ id: schema.orders.id }).from(schema.orders)
    .where(and(eq(schema.orders.customerId, c.id), gte(schema.orders.eventDate, today), inArray(schema.orders.status, [...STATUS_UPCOMING])))
    .orderBy(asc(schema.orders.eventDate), asc(schema.orders.id));
  const days = recentDays(s);
  const past = days > 0
    ? await db.select({ id: schema.orders.id }).from(schema.orders)
      .where(and(eq(schema.orders.customerId, c.id), lt(schema.orders.eventDate, today), gte(schema.orders.eventDate, addDays(today, -days)), inArray(schema.orders.status, [...STATUS_RECENT])))
      .orderBy(desc(schema.orders.eventDate), desc(schema.orders.id))
    : [];
  return [...up, ...past].map((o) => o.id).slice(0, 10);
}

/** "9:00 AM – 12:00 PM" = 9 AM and 12 PM; "Mutze Shabbos, delivery from 7:15 PM" = from 7:15 PM; else null. */
export function windowTimes(label: string): { from: string; to?: string } | null {
  const t = [...String(label).matchAll(/(\d{1,2})(?::(\d{2}))?\s*([AP])\.?\s*M\.?/gi)].map((m) => `${Number(m[1])}${m[2] && m[2] !== "00" ? `:${m[2]}` : ""} ${m[3].toUpperCase()}M`);
  if (!t.length) return null;
  return t.length >= 2 ? { from: t[0], to: t[1] } : { from: t[0] };
}

export type StatusFacts = {
  orderId: number;
  eventDate: string;
  items: { qty: number; name: string }[];
  window: { from: string; to?: string } | null;
  balanceCents: number;
  signed: boolean;
};

/** What the order status says about one order (null: gone, cancelled or empty). */
export async function orderStatusFacts(orderId: number, s: Record<string, unknown>): Promise<StatusFacts | null> {
  const full = await getOrderWithItems(orderId);
  if (!full || !full.items.length || !(STATUS_RECENT as readonly string[]).includes(full.order.status)) return null;
  const { balanceDueCents } = await import("@/lib/balance-due");
  // the same delivery time the paid summary shows (a saved time, the Mutze Shabbos time, or the usual morning window)
  const summary = paidSummary("", [{ order: full.order as never, items: full.items }], s);
  const label = summary.days[0]?.deliveryTime ?? "";
  const [signed] = await db.select({ id: schema.termsAcceptances.id }).from(schema.termsAcceptances).where(eq(schema.termsAcceptances.orderId, orderId)).limit(1);
  return {
    orderId,
    eventDate: full.order.eventDate,
    items: full.items.map((i) => ({ qty: i.qty, name: i.name })),
    window: windowTimes(label),
    balanceCents: Math.max(0, balanceDueCents(full.order)),
    signed: Boolean(signed),
  };
}

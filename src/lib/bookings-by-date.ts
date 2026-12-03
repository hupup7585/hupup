import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import type { OrderStatus } from "@/lib/db/schema";
import { addDays, isValidISO } from "@/lib/dates";
import { getSettings } from "@/lib/settings";
import { staffDeliveryDay, staffTimeSortKey } from "@/lib/mutze-night";

/**
 * Bookings by Date (Abraham, Dec 1, 2026, 4:36 PM ET: "I must have an extra entry with all orders divided by date. The
 * bookings. I should be able to see every time for one date. Search any date, and see all orders. Also from the past.").
 * Every order whose rental day is the date, and in a second list the orders picked up that day (rented on an earlier
 * day), any status except abandoned phone carts (cancelled before a customer was given, as the Orders list hides them).
 * Any date, past or future. Read only.
 */
export type DayBooking = {
  id: number;
  status: OrderStatus;
  event_date: string;
  pickup_date: string;
  customer_name: string | null;
  customer_phone: string | null;
  delivery_time: string | null;
  delivery_address: string | null;
  items: string | null;
  total_cents: number | null;
  subtotal_cents: number;
  paid_cents: number;
};

/** A date from the address bar, or today when it is missing or not a real date. */
export const dayOrToday = (v: string | undefined, today: string) => (v && isValidISO(v) ? v : today);
export const prevDay = (d: string) => addDays(d, -1);
export const nextDay = (d: string) => addDays(d, 1);

const ABANDONED = sql`(o.status = 'CANCELLED' AND o.customer_id IS NULL)`;

export async function bookingsForDay(day: string): Promise<{ rentals: DayBooking[]; pickups: DayBooking[] }> {
  if (!isValidISO(day)) return { rentals: [], pickups: [] };
  const rows = async (where: ReturnType<typeof sql>) =>
    (
      await db.execute(sql`
      SELECT o.id, o.status, o.event_date::text AS event_date, o.pickup_date::text AS pickup_date,
             c.name AS customer_name, COALESCE(o.text_phone, c.phone) AS customer_phone,
             o.delivery_time, o.delivery_address, o.total_cents, o.subtotal_cents, o.paid_cents,
             (SELECT string_agg(oi.qty || ' × ' || p.name, ', ' ORDER BY oi.id) FROM order_items oi
                JOIN products p ON p.id = oi.product_id WHERE oi.order_id = o.id) AS items
      FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
      WHERE ${where} AND NOT ${ABANDONED}
      ORDER BY (o.status = 'CANCELLED'), o.delivery_time NULLS LAST, o.id`)
    ).rows as DayBooking[];
  // Mutze Shabbos after midnight (Abraham, Dec 1, 2026, 4:54 PM ET): a Sunday delivery from midnight until the cut-off
  // is the Saturday before's Mutze Shabbos, so it is listed on the Saturday (and not on the Sunday)
  const cutoff = (await getSettings()).mutzeNightCutoff;
  const next = addDays(day, 1);
  const [both, pickups] = await Promise.all([rows(sql`o.event_date IN (${day}::date, ${next}::date)`), rows(sql`o.pickup_date = ${day}::date`)]);
  // listed by time, cancelled last; an after-midnight Mutze Shabbos time comes after the Saturday's other times
  const key = (b: DayBooking) => (b.status === "CANCELLED" ? 10000 : 0) + staffTimeSortKey(b.event_date, b.delivery_time, cutoff);
  const rentals = both.filter((b) => staffDeliveryDay(b.event_date, b.delivery_time, cutoff) === day).sort((a, b) => key(a) - key(b) || a.id - b.id);
  // a pickup is every order picked up this day that is not already a rental of this day: this includes an after-midnight
  // Mutze Shabbos delivery (saved on the Sunday, listed under Saturday) that is picked up on that same Sunday
  return { rentals, pickups: pickups.filter((b) => !rentals.some((r) => r.id === b.id)) };
}

export const orderTotal = (b: Pick<DayBooking, "total_cents" | "subtotal_cents">) => b.total_cents ?? b.subtotal_cents;

/** The day's count and money: every booking that is not cancelled (a cancelled one is listed but not counted). */
export function daySums(rentals: DayBooking[]): { count: number; totalCents: number; paidCents: number; cancelled: number } {
  const live = rentals.filter((b) => b.status !== "CANCELLED");
  return {
    count: live.length,
    totalCents: live.reduce((t, b) => t + orderTotal(b), 0),
    paidCents: live.reduce((t, b) => t + b.paid_cents, 0),
    cancelled: rentals.length - live.length,
  };
}

/**
 * Decided item A15 (Dec 1, 2026): one date is the decision. The listed alternatives, a date range and print / export,
 * are a switch (bookingsRangeOn, Off). A range is up to RANGE_MAX_DAYS days; each day is listed as on its own page.
 */
export const RANGE_MAX_DAYS = 31;
export const rangeOn = (st: Record<string, unknown>) => st.bookingsRangeOn === true;
/** The range from..to (to on or after from, at most RANGE_MAX_DAYS days), or null when it is not a real range. */
export function rangeDays(from: string, to: string | undefined): string[] | null {
  if (!isValidISO(from) || !to || !isValidISO(to) || to < from) return null;
  const days: string[] = [];
  for (let d = from; d <= to && days.length < RANGE_MAX_DAYS; d = addDays(d, 1)) days.push(d);
  return days;
}
export async function bookingsForRange(days: string[]): Promise<{ day: string; rentals: DayBooking[]; pickups: DayBooking[] }[]> {
  const out = [];
  for (const day of days) out.push({ day, ...(await bookingsForDay(day)) });
  return out;
}
/** The rows for Download CSV: one row per rental and pickup, with its date and whether it is a rental or a pickup. */
export function rangeSheet(list: { day: string; rentals: DayBooking[]; pickups: DayBooking[] }[], orderNo: (id: number) => string): { header: string[]; rows: string[][] } {
  const header = ["Date", "Kind", "Order Number", "Customer", "Phone", "Items", "Delivery Time", "Address", "Total", "Paid", "Status"];
  const row = (day: string, kind: string, b: DayBooking) => [day, kind, orderNo(b.id), b.customer_name ?? "", b.customer_phone ?? "", b.items ?? "", b.delivery_time ?? "", b.delivery_address ?? "", (orderTotal(b) / 100).toFixed(2), (b.paid_cents / 100).toFixed(2), b.status];
  return { header, rows: list.flatMap((d) => [...d.rentals.map((b) => row(d.day, "Rental", b)), ...d.pickups.map((b) => row(d.day, "Pickup", b))]) };
}

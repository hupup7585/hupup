/**
 * W-07 (deep check website, Dec 2, 2026, 8:40 PM ET): online booking, phase 1.
 *
 * Admin > Settings > Website: switches > Online booking: off (today: no online booking, the booking addresses go
 * where the Owner chose) or preview (only the Owner, signed in, can try it at Admin > Website > Online Booking
 * Preview: pick a date, see the items with what is free that day, and get the same quote the New Booking screen
 * gives). Phase 1 never saves an order, holds an item or takes a payment. Opening it to customers ("on") waits for
 * phase 2 and for Abraham's approved words, so it is not a choice yet.
 */
import { db, schema } from "@/lib/db";
import { asc, eq } from "drizzle-orm";
import { getSettings } from "@/lib/settings";
import { isValidISO } from "@/lib/dates";

export const ONLINE_BOOKING_MODES = ["off", "preview"] as const;
export type OnlineBookingMode = (typeof ONLINE_BOOKING_MODES)[number];

export function onlineBookingMode(s: Record<string, unknown>): OnlineBookingMode {
  const v = String(s.siteOnlineBooking ?? "off").trim().toLowerCase();
  return (ONLINE_BOOKING_MODES as readonly string[]).includes(v) ? (v as OnlineBookingMode) : "off";
}

export type OnlineBookingItem = { id: number; name: string; category: string; priceCents: number; free: number };

export type OnlineBookingDay = { date: string; closed: boolean; reason: string | null; items: OnlineBookingItem[] };

/** The day's items with how many are free (the same check New Booking uses). Nothing is written. */
export async function onlineBookingDay(date: string): Promise<OnlineBookingDay | null> {
  if (!isValidISO(date)) return null;
  const s = await getSettings();
  const { dayInfo } = await import("@/lib/jewish-calendar");
  const info = dayInfo(date, s as never);
  if (info.closed) return { date, closed: true, reason: info.reason, items: [] };
  const rows = await db
    .select({ id: schema.products.id, name: schema.products.name, priceCents: schema.products.priceCents, quantity: schema.products.quantity, category: schema.categories.name })
    .from(schema.products)
    .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(eq(schema.products.active, true))
    .orderBy(asc(schema.products.sortOrder), asc(schema.products.id));
  const { checkBookable } = await import("@/lib/availability");
  const items: OnlineBookingItem[] = [];
  for (const r of rows) items.push({ id: r.id, name: r.name, category: r.category ?? "", priceCents: r.priceCents, free: Math.max(0, await checkBookable(r.id, r.quantity, date)) });
  return { date, closed: false, reason: null, items };
}

/** The quote for the chosen items: quantities above what is free are cut to what is free. Nothing is written. */
export async function onlineBookingQuote(input: { date: string; items: Record<string, number>; address: string; phone: string }) {
  const day = await onlineBookingDay(input.date);
  if (!day || day.closed) return { day, picked: [], quote: null };
  const free = new Map(day.items.map((i) => [i.id, i.free]));
  const picked = Object.entries(input.items)
    .map(([id, q]) => ({ productId: Number(id), qty: Math.min(Math.max(0, Math.floor(Number(q) || 0)), free.get(Number(id)) ?? 0) }))
    .filter((i) => i.qty > 0);
  const { toE164 } = await import("@/lib/phone");
  const { quoteBooking } = await import("@/lib/order-pricing");
  const quote = picked.length
    ? await quoteBooking({ items: picked, eventDate: input.date, thuSun: false, phone: input.phone ? toE164(input.phone) : null, address: input.address.trim() || null })
    : null;
  return { day, picked, quote };
}

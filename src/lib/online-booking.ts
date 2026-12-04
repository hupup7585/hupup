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

/**
 * New plan NP-W09 / P1-2 (Website-First p1 and 19, Dec 3, 2026): the Phase 1 lock. When the Owner turns it on, the
 * website stays information and inquiry only: online booking (even the Owner preview) and its pickup option are off,
 * whatever their own switches say. Off (the default): every switch works as today.
 */
export const phase1Locked = (s: Record<string, unknown>) => s.sitePhase1Lock === true || s.sitePhase1Lock === "on" || s.sitePhase1Lock === "true";

export function onlineBookingMode(s: Record<string, unknown>): OnlineBookingMode {
  if (phase1Locked(s)) return "off";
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
  const staffOnly = await (await import("@/lib/catalog-more")).staffOnlyIds(s as unknown as Record<string, unknown>); // new plan A238 (Off = none)
  for (const r of rows.filter((x) => !staffOnly.has(x.id))) items.push({ id: r.id, name: r.name, category: r.category ?? "", priceCents: r.priceCents, free: Math.max(0, await checkBookable(r.id, r.quantity, date)) });
  return { date, closed: false, reason: null, items };
}

/** The quote for the chosen items: quantities above what is free are cut to what is free. Nothing is written. */
export async function onlineBookingQuote(input: { date: string; items: Record<string, number>; address: string; phone: string; pickup?: boolean }) {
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
  // W25 (decided items): customer pickup, no delivery charge (Admin switch, off = today); items marked "no pickup" keep delivery
  if (input.pickup && quote && picked.length) {
    const { getSettings } = await import("@/lib/settings");
    const p = (await import("@/lib/decided-alternatives")).pickupOptions((await getSettings()) as never);
    const blocked = picked.filter((i) => p.offItems.includes(i.productId)).map((i) => i.productId);
    if (!p.on || !p.address) return { day, picked, quote, pickup: { ok: false as const, reason: "Pickup is not offered." } };
    if (blocked.length) return { day, picked, quote, pickup: { ok: false as const, reason: "Some items are delivery only.", blocked } };
    const at = await quoteBooking({ items: picked, eventDate: input.date, thuSun: false, phone: input.phone ? toE164(input.phone) : null, address: p.address });
    const pct = at.taxPercent ?? 0;
    const taxCents = Math.round((at.subtotalCents * pct) / 100);
    return { day, picked, quote: { ...at, deliveryCents: 0, taxCents, totalCents: at.subtotalCents + taxCents, problem: null }, pickup: { ok: true as const, address: p.address, times: p.times } };
  }
  return { day, picked, quote };
}

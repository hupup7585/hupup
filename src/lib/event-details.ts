import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { toE164 } from "@/lib/phone";

/**
 * New plan WF-4.4-3 (Dec 3, 2026), migration 0162: an order's event details, filled by staff on the order page and shown
 * on the driver's stop. Staff only (never in customer messages). Behind eventDetailsOn (default Off). Logged.
 */
export const eventDetailsOn = (s: Record<string, unknown>) => s.eventDetailsOn === true;
// Main proof 3 (Dec 3, 2026): Rental Starts / Rental Ends, staff only, read by the hourly and time-of-day price rules
// (src/lib/rule-types/rate-rules.ts, rateRulesOn, Off by default); empty = not known, so no hourly rule applies.
export const EVENT_FIELDS = ["venue", "contact", "contactPhone", "eventType", "surface", "power", "guests", "windowFrom", "windowTo", "startTime", "endTime"] as const;
export type EventField = (typeof EVENT_FIELDS)[number];
export const EVENT_LABEL: Record<EventField, string> = { venue: "Venue Name", contact: "On-Site Contact", contactPhone: "On-Site Phone", eventType: "Event Type", surface: "Surface", power: "Power Access", guests: "Guest Count", windowFrom: "Arrive From", windowTo: "Arrive By", startTime: "Rental Starts", endTime: "Rental Ends" };
export class EventDetailsError extends Error {}
/** Keys other services save in event details (never typed in the box, never shown to customers). */
export const SYSTEM_DETAIL_KEYS = ["bufferBeforeDays", "bufferAfterDays", "deliveryMethod", "pullSheetItems", "optionalLines", "closedAs", "closedReason", "quoteHoldFor"] as const;

export function parseEventDetails(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of EVENT_FIELDS) {
    const v = String(fd.get(f) ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!v) continue;
    if (/[<>]/.test(v)) throw new EventDetailsError("Plain words only (no < or >).");
    if (f === "contactPhone") {
      const p = toE164(v);
      if (!p) throw new EventDetailsError("The on-site phone needs 10 digits.");
      out[f] = p;
    } else if (f === "guests") {
      if (!/^\d{1,5}$/.test(v)) throw new EventDetailsError("Guest count: a whole number.");
      out[f] = String(Number(v));
    } else if (f === "windowFrom" || f === "windowTo" || f === "startTime" || f === "endTime") {
      // WF-8-3: a staff-only time window for the delivery stop, typed like 9:00 AM or 14:30
      const t = clockMinutes(v);
      if (t === null) throw new EventDetailsError(`${EVENT_LABEL[f]}: a time like 9:00 AM.`);
      out[f] = clockText(t);
    } else out[f] = v;
  }
  if (out.windowFrom && out.windowTo && clockMinutes(out.windowTo)! <= clockMinutes(out.windowFrom)!) throw new EventDetailsError("Arrive By must be after Arrive From.");
  if (out.startTime && out.endTime && clockMinutes(out.endTime)! <= clockMinutes(out.startTime)!) throw new EventDetailsError("Rental Ends must be after Rental Starts.");
  return out;
}

/** "9:00 AM", "9am", "14:30" -> minutes after midnight (null = not a time). */
export function clockMinutes(v: string): number | null {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?\s*$/i.exec(v);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3].toLowerCase() === "p" ? 12 : 0);
  } else if (h > 23) return null;
  return h * 60 + min;
}
export const clockText = (t: number) => `${((Math.floor(t / 60) + 11) % 12) + 1}:${String(t % 60).padStart(2, "0")} ${t >= 720 ? "PM" : "AM"}`;

/** The stop's window start in minutes (for sorting), or null. */
export const windowStart = (d: unknown) => {
  const x = d && typeof d === "object" ? (d as Record<string, string>) : {};
  return x.windowFrom ? clockMinutes(x.windowFrom) : null;
};

export async function saveEventDetails(orderId: number, details: Record<string, string>, userId: number | null) {
  const [o] = await db.select({ d: schema.orders.eventDetails }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new EventDetailsError("Order not found.");
  const before = (o.d ?? {}) as Record<string, string>;
  // New plan A458: the setup surface picked on New Booking or Edit Order and its free accessories are kept (they are
  // changed only there); with none picked, the box's own surface field works as before
  if (before.surfaceKey) {
    const acc = (before as Record<string, unknown>).surfaceAccessories;
    details = { ...details, surfaceKey: before.surfaceKey, ...(before.surface ? { surface: before.surface } : {}) };
    if (acc) (details as Record<string, unknown>).surfaceAccessories = acc;
  }
  // Main proof (Dec 3, 2026): keys other services keep on the order (buffer days, delivery method, pull sheet extras,
  // lost or declined, the quote a hold came from) are not event fields, so the box never removes them
  for (const k of SYSTEM_DETAIL_KEYS) if ((before as Record<string, unknown>)[k] !== undefined && (details as Record<string, unknown>)[k] === undefined) (details as Record<string, unknown>)[k] = (before as Record<string, unknown>)[k];
  const same = (a: Record<string, string>) => JSON.stringify(Object.entries(a).sort(([x], [y]) => x.localeCompare(y)));
  if (same(before) === same(details)) return false; // jsonb keeps its own key order
  await db.update(schema.orders).set({ eventDetails: details }) /* audit: not updatedAt, so an open Edit Order is not refused for it */.where(eq(schema.orders.id, orderId));
  await db.insert(schema.auditLog).values({ userId, action: "order.event_details", entityType: "order", entityId: String(orderId), before, after: details });
  // Main proof 3 (feeRulesOn, Off = nothing): a guest count or surface typed now can bring an automatic fee
  await (await import("@/lib/rule-types/fee-rules")).addMissingFeeRules(orderId, userId).catch(() => []);
  return true;
}

/** "Venue Name: Shul Hall · Guest Count: 80" ("" = none). */
export function eventLine(d: unknown, show: (p: string) => string = (p) => p): string {
  const x = d && typeof d === "object" ? (d as Record<string, string>) : {};
  return EVENT_FIELDS.filter((f) => x[f]).map((f) => `${EVENT_LABEL[f]}: ${f === "contactPhone" ? show(x[f]) : x[f]}`).join(" · ");
}

/**
 * WF-8-3: deliveries that have an Arrive From time are put in that order among themselves, in the places deliveries with
 * a time held; everything else (pickups, deliveries without one) keeps its place.
 */
export function sortByWindow<T extends { stop: string; o: { eventDetails?: unknown } }>(stops: T[]): T[] {
  const timed = stops.filter((x) => x.stop === "delivery" && windowStart(x.o.eventDetails) !== null);
  const sorted = timed.map((x, i) => ({ x, i, w: windowStart(x.o.eventDetails)! })).sort((a, b) => a.w - b.w || a.i - b.i).map((y) => y.x);
  let k = 0;
  return stops.map((x) => (x.stop === "delivery" && windowStart(x.o.eventDetails) !== null ? sorted[k++] : x));
}

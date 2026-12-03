import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { toE164 } from "@/lib/phone";

/**
 * New plan WF-4.4-3 (Dec 3, 2026), migration 0161: an order's event details, filled by staff on the order page and shown
 * on the driver's stop. Staff only (never in customer messages). Behind eventDetailsOn (default Off). Logged.
 */
export const eventDetailsOn = (s: Record<string, unknown>) => s.eventDetailsOn === true;
export const EVENT_FIELDS = ["venue", "contact", "contactPhone", "eventType", "surface", "power", "guests"] as const;
export type EventField = (typeof EVENT_FIELDS)[number];
export const EVENT_LABEL: Record<EventField, string> = { venue: "Venue Name", contact: "On-Site Contact", contactPhone: "On-Site Phone", eventType: "Event Type", surface: "Surface", power: "Power Access", guests: "Guest Count" };
export class EventDetailsError extends Error {}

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
    } else out[f] = v;
  }
  return out;
}

export async function saveEventDetails(orderId: number, details: Record<string, string>, userId: number | null) {
  const [o] = await db.select({ d: schema.orders.eventDetails }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1);
  if (!o) throw new EventDetailsError("Order not found.");
  const before = (o.d ?? {}) as Record<string, string>;
  const same = (a: Record<string, string>) => JSON.stringify(Object.entries(a).sort(([x], [y]) => x.localeCompare(y)));
  if (same(before) === same(details)) return false; // jsonb keeps its own key order
  await db.update(schema.orders).set({ eventDetails: details, updatedAt: new Date() }).where(eq(schema.orders.id, orderId));
  await db.insert(schema.auditLog).values({ userId, action: "order.event_details", entityType: "order", entityId: String(orderId), before, after: details });
  return true;
}

/** "Venue Name: Shul Hall · Guest Count: 80" ("" = none). */
export function eventLine(d: unknown, show: (p: string) => string = (p) => p): string {
  const x = d && typeof d === "object" ? (d as Record<string, string>) : {};
  return EVENT_FIELDS.filter((f) => x[f]).map((f) => `${EVENT_LABEL[f]}: ${f === "contactPhone" ? show(x[f]) : x[f]}`).join(" · ");
}

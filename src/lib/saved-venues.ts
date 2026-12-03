import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/**
 * Main's plan CR-3 (Complete Rental p5 §4, p8 §6.3; Website-First p5 §4.2; Dec 3, 2026): an organization (a customer,
 * with a type such as School from customerTypes) with several contacts and several reusable venues, and an order that
 * links to the organization and one of its venues. The organization, its people and its addresses already exist (the
 * customer, customer_contacts from migration 0151, customerContactsOn). The missing part is here: a venue is one of
 * the customer's saved addresses (customer_contacts, kind "address", the label is the venue's name), and an order is
 * linked to one of them. The link is kept in the order's event details (venue, venueAddress, venueContactId; no
 * migration). Behind savedVenuesOn (default Off = nothing linked, as today). Staff only; nothing is sent to anyone.
 */
export const savedVenuesOn = (s: Record<string, unknown>) => s.savedVenuesOn === true;

export class VenueError extends Error {}

export type SavedVenue = { contactId: number; name: string; address: string };

/** The customer's saved venues: their saved addresses that are not removed, oldest first. */
export async function customerVenues(customerId: number): Promise<SavedVenue[]> {
  const rows = await db
    .select()
    .from(schema.customerContacts)
    .where(and(eq(schema.customerContacts.customerId, customerId), eq(schema.customerContacts.kind, "address"), isNull(schema.customerContacts.removedAt)))
    .orderBy(schema.customerContacts.id);
  return rows.map((r) => ({ contactId: r.id, name: r.label ?? r.value, address: r.value }));
}

/**
 * Links an order to one of its own customer's saved venues. Refused while the switch is off, when the order has no
 * customer, or when the venue is not a saved address of that customer. Only the event details change (never the
 * delivery address, the price or the stock); the change is in the activity log.
 */
export async function linkOrderVenue(orderId: number, contactId: number, userId: number | null, settings?: Record<string, unknown>): Promise<SavedVenue> {
  const s = settings ?? ((await (await import("@/lib/settings")).getSettings()) as unknown as Record<string, unknown>);
  if (!savedVenuesOn(s)) throw new VenueError("Saved venues are turned off in Settings.");
  return db.transaction(async (tx) => {
    const [o] = await tx.select({ customerId: schema.orders.customerId, d: schema.orders.eventDetails }).from(schema.orders).where(eq(schema.orders.id, orderId)).limit(1).for("update");
    if (!o) throw new VenueError("Order not found.");
    if (!o.customerId) throw new VenueError("This order has no customer yet.");
    const [c] = await tx
      .select()
      .from(schema.customerContacts)
      .where(and(eq(schema.customerContacts.id, contactId), eq(schema.customerContacts.customerId, o.customerId), eq(schema.customerContacts.kind, "address"), isNull(schema.customerContacts.removedAt)))
      .limit(1);
    if (!c) throw new VenueError("That venue is not one of this customer's saved addresses.");
    const venue: SavedVenue = { contactId: c.id, name: c.label ?? c.value, address: c.value };
    const before = (o.d ?? {}) as Record<string, string>;
    const after = { ...before, venue: venue.name.slice(0, 120), venueAddress: venue.address, venueContactId: String(venue.contactId) };
    // audit: not updatedAt, so an open Edit Order is not refused for it (as saveEventDetails)
    await tx.update(schema.orders).set({ eventDetails: after }).where(eq(schema.orders.id, orderId));
    await tx.insert(schema.auditLog).values({ userId, action: "order.venue_linked", entityType: "order", entityId: String(orderId), before, after });
    return venue;
  });
}

/** The saved venue an order is linked to (null = none). */
export function linkedVenueId(eventDetails: unknown): number | null {
  const x = eventDetails && typeof eventDetails === "object" ? (eventDetails as Record<string, string>) : {};
  const n = Number(x.venueContactId);
  return Number.isInteger(n) && n > 0 ? n : null;
}

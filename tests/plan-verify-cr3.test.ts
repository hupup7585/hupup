import { describe, expect, it, vi } from "vitest";

/* Main's plan, section 7 row 28 (CR-3): "One school with two contacts and two venues; an order links to the school and
   one venue." The school is a customer with the type School and two people (customer_contacts, migration 0151, built by
   Admin behind customerContactsOn). The venues and the order's link to one of them are src/lib/saved-venues.ts, behind
   savedVenuesOn (default Off = today). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { addContact, listContacts, setCustomerType } from "@/lib/customer-contacts";
import { customerVenues, linkOrderVenue, linkedVenueId, VenueError } from "@/lib/saved-venues";
import { createOrderWithItems } from "@/lib/orders";
import { checkBookable } from "@/lib/availability";

const ON = { savedVenuesOn: true };

describe("CR-3: one school with two contacts and two venues; an order links to the school and one venue", () => {
  it("the switch starts Off and is in All Settings", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).savedVenuesOn).toBe(false);
  });

  it("builds the school, links an order to it and to one venue; nothing else on the order changes", async () => {
    const [school] = await db.insert(schema.customers).values({ name: "Verify Cheder", phone: "+18455550771", address: "1 School Rd, Monroe, NY 10950" }).returning();
    const [other] = await db.insert(schema.customers).values({ name: "Other Family", phone: "+18455550772" }).returning();
    await setCustomerType(school.id, "School", ["Family", "School"], null);
    await addContact(school.id, "person", "Leah Principal", "Principal", null);
    await addContact(school.id, "person", "Moshe Office", "Office", null);
    const hall = await addContact(school.id, "address", "1 School Rd, Monroe, NY 10950", "Main Building", null);
    const field = await addContact(school.id, "address", "20 Park Ave, Monroe, NY 10950", "Sports Field", null);
    const elsewhere = await addContact(other.id, "address", "5 Other St, Monroe, NY 10950", "Their Yard", null);

    const [sc] = await db.select().from(schema.customers).where(eq(schema.customers.id, school.id));
    expect(sc.customerType).toBe("School");
    const contacts = await listContacts(school.id);
    expect(contacts.filter((c) => c.kind === "person").map((c) => c.value)).toEqual(["Leah Principal", "Moshe Office"]);
    expect(await customerVenues(school.id)).toEqual([
      { contactId: hall.id, name: "Main Building", address: "1 School Rd, Monroe, NY 10950" },
      { contactId: field.id, name: "Sports Field", address: "20 Park Ave, Monroe, NY 10950" },
    ]);

    const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloons" }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "School Castle", priceCents: 15000, quantity: 2, active: true }).returning();
    const r = await createOrderWithItems({ items: [{ productId: p.id, qty: 1 }], eventDate: "2027-05-11", channel: "POS", status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() + 600_000), paidCents: 0, customer: { name: "Verify Cheder", phone: "+18455550771", address: "1 School Rd, Monroe, NY 10950" } });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const before = (await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId)))[0];
    expect(before.customerId).toBe(school.id); // the order links to the school
    const free = await checkBookable(p.id, 1, "2027-05-11");

    // Off (the default): refused, nothing changes
    await expect(linkOrderVenue(r.orderId, field.id, null, {})).rejects.toBeInstanceOf(VenueError);
    // On: another customer's address is refused
    await expect(linkOrderVenue(r.orderId, elsewhere.id, null, ON)).rejects.toThrow(/not one of this customer's saved addresses/);

    const v = await linkOrderVenue(r.orderId, field.id, null, ON);
    expect(v).toEqual({ contactId: field.id, name: "Sports Field", address: "20 Park Ave, Monroe, NY 10950" });
    const after = (await db.select().from(schema.orders).where(eq(schema.orders.id, r.orderId)))[0];
    expect(after.customerId).toBe(school.id);
    expect(linkedVenueId(after.eventDetails)).toBe(field.id);
    expect(after.eventDetails).toMatchObject({ venue: "Sports Field", venueAddress: "20 Park Ave, Monroe, NY 10950" });
    // nothing else on the order moves: address, totals, status, updatedAt (an open Edit Order is not refused), stock
    for (const k of ["deliveryAddress", "totalCents", "subtotalCents", "deliveryFeeCents", "status", "eventDate"] as const) expect(after[k], k).toEqual(before[k]);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(await checkBookable(p.id, 1, "2027-05-11")).toBe(free);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.venue_linked"));
    expect(log).toHaveLength(1);
  });
});

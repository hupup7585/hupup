import { describe, expect, it, vi } from "vitest";

/* Deep check 17:56 S12: an invoice from a booking with an extra charge saved as a negative offer amount (Thursday to
   Sunday, Friday plus Mutze Shabbes, a closed day booked from the day before) was refused ("Discount and tax can't be
   negative"). The extra is now its own line and the invoice total equals the order's. In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { docDetail, docFromBooking } from "@/lib/invoices";
import { OFFER_NOTES } from "@/lib/offers";

async function booking(o: { offerDiscountCents: number; offerNote: string | null; taxCents: number; totalCents: number }) {
  const [cat] = await db.insert(schema.categories).values({ name: `Cat ${Math.random()}`, sortOrder: 2, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 2, active: true, sortOrder: 1 }).returning();
  const [ord] = await db
    .insert(schema.orders)
    .values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-17", pickupDate: "2026-12-21", subtotalCents: 20000, deliveryFeeCents: 1000, deliveryAddress: "5 Main St, Monroe", ...o })
    .returning();
  await db.insert(schema.orderItems).values({ orderId: ord.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return ord.id;
}

describe("invoice from a booking with an extra charge (S12)", () => {
  it("Thursday to Sunday (1.5 times the rental): made, the extra is its own line, total = the order's total", async () => {
    // $200.00 rental + $100.00 extra + $10.00 delivery = $310.00, tax $25.19, total $335.19
    const id = await booking({ offerDiscountCents: -10000, offerNote: OFFER_NOTES.thuSun, taxCents: 2519, totalCents: 33519 });
    const inv = await docFromBooking(id, "invoice", 1);
    const d = (await docDetail(inv.id))!;
    expect(d.doc.amountCents).toBe(33519);
    expect(d.doc.discountCents).toBe(0);
    expect(d.lines.map((l) => [l.description, l.qty, l.unitCents])).toContainEqual([OFFER_NOTES.thuSun, 1, 10000]);
  });
  it("Friday plus Mutze Shabbes (one and a half days): the same", async () => {
    const id = await booking({ offerDiscountCents: -10000, offerNote: OFFER_NOTES.friMutze, taxCents: 2519, totalCents: 33519 });
    const d = (await docDetail((await docFromBooking(id, "invoice", 1)).id))!;
    expect(d.doc.amountCents).toBe(33519);
    expect(d.lines.some((l) => l.description === OFFER_NOTES.friMutze && l.unitCents === 10000)).toBe(true);
  });
  it("a real discount still comes off as a discount (M28 unchanged), with no extra line", async () => {
    const id = await booking({ offerDiscountCents: 3000, offerNote: "Customer discount: 15%", taxCents: 1463, totalCents: 19463 });
    const d = (await docDetail((await docFromBooking(id, "invoice", 1)).id))!;
    expect([d.doc.discountCents, d.doc.amountCents]).toEqual([3000, 19463]);
    expect(d.lines).toHaveLength(2); // the rental and the delivery
  });
});

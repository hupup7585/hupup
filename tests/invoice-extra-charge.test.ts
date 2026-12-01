import { describe, expect, it, vi } from "vitest";

/*
 * Books / Invoices bug 1 (Hark for Abraham, Dec 1, 2026): an invoice made from a booking with an extra charge
 * (Thursday to Sunday, a closed day, Friday plus Mutze Shabbos, a Mutze Shabbos price over 100 percent) used to fail
 * with "Discount and tax can't be negative." The extra is its own line, the discount stays 0 and the invoice total
 * equals the booking's total, for rentals, ocean balls and other items, with or without a saved total.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { docDetail, docFromBooking } from "@/lib/invoices";

const CASES = [
  { note: "Thursday to Sunday: 1.5 times the rental", eventDate: "2026-12-10", pickupDate: "2026-12-13", extra: 5000 },
  { note: "Friday and Mutze Shabbos: one and a half days", eventDate: "2026-12-11", pickupDate: "2026-12-13", extra: 5000 },
  { note: "Friday and Mutze Shabbes: one and a half days", eventDate: "2026-12-11", pickupDate: "2026-12-13", extra: 5000 }, // saved before Nov 30
  { note: "Closed day: one and a half days", eventDate: "2026-12-10", pickupDate: "2026-12-12", extra: 5000 },
  { note: "Closed day: 2 days", eventDate: "2026-12-10", pickupDate: "2026-12-12", extra: 10000 },
  { note: "Mutze Shabbes price (125% of one-day price)", eventDate: "2026-12-12", pickupDate: "2026-12-13", extra: 2500 },
];

describe("invoice from a booking with an extra charge (Books bug 1)", () => {
  let n = 0;
  for (const c of CASES)
    for (const category of ["Bounce Houses", "Ocean Balls", "Party Extras"])
      for (const savedTotal of [true, false])
        it(`${c.note} / ${category} / ${savedTotal ? "saved total" : "no saved total"}: never refused, adds up to the booking`, async () => {
          n++;
          const [cat] = await db.insert(schema.categories).values({ name: `${category} ${n}`, sortOrder: n, active: true }).returning();
          const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: `Item ${n}`, priceCents: 10000, quantity: 5, active: true, sortOrder: 1 }).returning();
          const total = 10000 + c.extra + 2000 + 1381;
          const [o] = await db
            .insert(schema.orders)
            .values({ status: "CONFIRMED", channel: "PHONE", eventDate: c.eventDate, pickupDate: c.pickupDate, subtotalCents: 10000, offerDiscountCents: -c.extra, offerNote: c.note, deliveryFeeCents: 2000, taxCents: 1381, totalCents: savedTotal ? total : (null as never), deliveryAddress: "5 Main St, Monroe" })
            .returning();
          await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
          const inv = await docFromBooking(o.id, "invoice", 1);
          const d = (await docDetail(inv.id))!;
          expect(d.doc.discountCents).toBe(0);
          expect(d.doc.amountCents).toBe(total);
          expect(d.lines.reduce((t, l) => t + l.lineCents, 0)).toBe(10000 + c.extra + 2000);
        });
});

import { describe, expect, it, vi } from "vitest";

/* Complete Rental System Appendix A (Books plan, later phase; Dec 3, 2026): more reports, each Off to start. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as R from "@/lib/books-more-reports";

const order = async (v: Partial<typeof schema.orders.$inferInsert>) => (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-11-10", pickupDate: "2026-11-11", subtotalCents: 10000, totalCents: 10000, paidCents: 0, ...v }).returning())[0];

describe("Books plan: more reports", () => {
  it("each is off to start", async () => {
    for (const k of Object.keys(R.MORE_REPORTS) as R.MoreReportKey[]) expect(await R.moreReportOn(k)).toBe(false);
  });

  it("customers, towns and staff; cancelled left out", async () => {
    const [a] = await db.insert(schema.customers).values({ name: "Ann", phone: "8455550111" } as never).returning();
    await order({ customerId: a.id, paidCents: 10000, deliveryAddress: "1 Main St, Monroe, NY 10950", createdByName: "Leah" });
    await order({ customerId: a.id, paidCents: 4000, totalCents: 6000, subtotalCents: 6000, deliveryZone: "Kiryas Joel", channel: "WEB" });
    await order({ customerId: a.id, status: "CANCELLED", paidCents: 0 });
    const c = await R.customersReport("2026-11-01", "2026-11-30");
    expect(c).toEqual([{ customer: "Ann", bookings: 2, paidCents: 14000, totalCents: 16000, lastEvent: "2026-11-10", averageCents: 8000 }]);
    const t = await R.townsReport("2026-11-01", "2026-11-30");
    expect(t.map((x) => x.town).sort()).toEqual(["Kiryas Joel", "Monroe"]);
    const s = await R.staffReport("2026-11-01", "2026-11-30");
    expect(s.map((x) => x.placedBy).sort()).toEqual(["Leah", "Website"]);
  });

  it("items rented includes items not rented", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Bounce", sortOrder: 1, active: true }).returning();
    const [p1] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 10000, quantity: 2, active: true }).returning();
    await db.insert(schema.products).values({ categoryId: cat.id, name: "Slide", priceCents: 20000, quantity: 1, active: true });
    const o = await order({});
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p1.id, qty: 2, unitPriceCents: 10000 } as never);
    const r = await R.itemsRentedReport("2026-11-01", "2026-11-30");
    expect(r[0]).toMatchObject({ name: "Castle", bookings: 1, qty: 2, listCents: 20000 });
    expect(r.at(-1)).toMatchObject({ name: "Slide", bookings: 0 });
  });

  it("money expected and overpaid", async () => {
    await order({ eventDate: "2026-12-20", pickupDate: "2026-12-21", paidCents: 3000 });
    await order({ eventDate: "2027-01-05", pickupDate: "2027-01-06", paidCents: 10000 });
    const e = await R.moneyExpected("2026-12-03");
    expect(e.byDay).toEqual([{ day: "2026-12-20", bookings: 1, dueCents: 7000 }]);
    expect(e.byMonth.map((m) => m.month)).toEqual(["2026-12", "2027-01"]);
    const over = await order({ paidCents: 12000 });
    expect((await R.overpaidReport()).map((x) => [x.orderId, x.overCents])).toEqual([[over.id, 2000]]);
    // Admin's audit example: total $100 here, paid $150, $30 refunded and added back to the balance: $20 over (not -$10)
    const back = await order({ paidCents: 15000, refundedCents: 3000, refundDueAgainCents: 3000 } as never);
    expect((await R.overpaidReport()).find((x) => x.orderId === back.id)?.overCents).toBe(2000);
  });

  it("town from the address", () => {
    expect(R.townOf({ deliveryZone: null, deliveryAddress: "5 Elm St, Harriman, NY 10926" })).toBe("Harriman");
    expect(R.townOf({ deliveryZone: " Monroe ", deliveryAddress: null })).toBe("Monroe");
  });
});

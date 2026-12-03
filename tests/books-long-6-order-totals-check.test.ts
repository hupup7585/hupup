import { describe, expect, it, vi } from "vitest";

/* LONG LIST item 6 (Dec 3, 2026): every booking adds up (read only). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { orderMismatches, reconcileOrders } from "@/lib/order-reconcile";

const base = { id: 1, status: "CONFIRMED", subtotalCents: 20000, deliveryFeeCents: 2500, taxCents: 1829, servicesCents: 0, totalCents: 24329, paidCents: 24329, refundedCents: 0, booksNetCents: 24329 };

describe("order totals check", () => {
  it("a booking that adds up has no problems", () => {
    expect(orderMismatches(base)).toEqual([]);
    expect(orderMismatches({ ...base, totalCents: null, booksNetCents: null })).toEqual([]);
  });
  it("a total that is not the sum of its parts, a refund above paid, and books that differ are each listed", () => {
    expect(orderMismatches({ ...base, totalCents: 24000 }).map((m) => m.check)).toEqual(["total"]);
    expect(orderMismatches({ ...base, totalCents: 24000 })[0].note).toBe("Rentals $200 + delivery $25 + tax $18.29 + services $0 is $243.29, but the total says $240.");
    expect(orderMismatches({ ...base, refundedCents: 30000, booksNetCents: -5671 }).map((m) => m.check)).toEqual(["refund"]);
    expect(orderMismatches({ ...base, booksNetCents: 20000 }).map((m) => m.check)).toEqual(["books"]);
  });
  it("reads every booking and the books for it, and changes nothing", async () => {
    const ok = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-04-01", pickupDate: "2027-04-02", subtotalCents: 10000, deliveryFeeCents: 0, taxCents: 813, totalCents: 10813, paidCents: 10813, refundedCents: 0 }).returning())[0];
    await B.addEntry({ entryDate: "2027-03-20", kind: "income", category: "Bookings", amountCents: 10813, method: "cash", orderId: ok.id, source: "auto" }, null);
    const bad = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-04-01", pickupDate: "2027-04-02", subtotalCents: 10000, deliveryFeeCents: 0, taxCents: 813, totalCents: 10000, paidCents: 5000, refundedCents: 0 }).returning())[0];
    await B.addEntry({ entryDate: "2027-03-20", kind: "income", category: "Bookings", amountCents: 4000, method: "cash", orderId: bad.id, source: "auto" }, null);
    const before = await db.select().from(schema.orders);
    const list = await reconcileOrders();
    expect(list.filter((m) => m.id === ok.id)).toEqual([]);
    expect(list.filter((m) => m.id === bad.id).map((m) => m.check)).toEqual(["total", "books"]);
    expect(await db.select().from(schema.orders)).toEqual(before);
  });
});

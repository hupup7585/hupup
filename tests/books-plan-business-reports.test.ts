import { describe, expect, it, vi } from "vitest";

/* Website-First p8 to p9 (Books plan B9, N14; Dec 3, 2026): repeat customers, quote conversion, item utilization. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { businessReportsOn, itemUtilization, quoteConversion, repeatCustomers } from "@/lib/books-business-reports";

const order = async (v: Partial<typeof schema.orders.$inferInsert>) => (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-11-10", pickupDate: "2026-11-11", subtotalCents: 10000, totalCents: 10000, paidCents: 0, ...v }).returning())[0];

describe("Books plan B9: business reports", () => {
  it("not shown to start", async () => {
    expect(await businessReportsOn()).toBe(false);
  });

  it("repeat customers: booked before, or twice in the dates; cancelled left out", async () => {
    const [a, b, c] = await db.insert(schema.customers).values([{ name: "A", phone: "8455550101" }, { name: "B", phone: "8455550102" }, { name: "C", phone: "8455550103" }] as never).returning();
    await order({ customerId: a.id, eventDate: "2026-06-01", pickupDate: "2026-06-02", paidCents: 10000 }); // A before
    await order({ customerId: a.id, paidCents: 10000 });
    await order({ customerId: b.id, paidCents: 5000 });
    await order({ customerId: c.id, eventDate: "2026-11-12", pickupDate: "2026-11-13", paidCents: 3000 });
    await order({ customerId: c.id, eventDate: "2026-11-20", pickupDate: "2026-11-21", paidCents: 2000 });
    await order({ customerId: b.id, status: "CANCELLED", eventDate: "2026-11-15", pickupDate: "2026-11-16" });
    const r = await repeatCustomers("2026-11-01", "2026-11-30");
    expect(r).toMatchObject({ customers: 3, repeat: 2, newCustomers: 1, repeatPaidCents: 15000, newPaidCents: 5000 });
  });

  it("quote conversion: booked against lost; lost never counted as sales", async () => {
    const q = await quoteConversion("2000-01-01", "2100-12-31");
    expect(q.booked).toBe(5);
    expect(q.lost).toBe(1);
    expect(q.bookedPct).toBeCloseTo(83.3, 1);
    const [quote] = await db.insert(schema.bookInvoices).values({ kind: "quote", customerName: "A", issueDate: "2026-11-01", amountCents: 1000, dueDate: "2026-12-01" } as never).returning();
    await db.insert(schema.bookInvoices).values({ kind: "quote", customerName: "B", issueDate: "2026-11-01", amountCents: 1000, dueDate: "2026-12-01" } as never);
    await db.insert(schema.bookInvoices).values({ kind: "invoice", customerName: "A", issueDate: "2026-11-02", amountCents: 1000, dueDate: "2026-12-01", relatedInvoiceId: quote.id } as never);
    const q2 = await quoteConversion("2000-01-01", "2100-12-31");
    expect(q2).toMatchObject({ quotes: 2, quotesTurned: 1, quotesPct: 50 });
  });

  it("item utilization: unit-days rented against possible", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Bounce", sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 10000, quantity: 2, active: true }).returning();
    const o1 = await order({ eventDate: "2026-12-01", pickupDate: "2026-12-02" });
    const o2 = await order({ eventDate: "2026-12-04", pickupDate: "2026-12-06" }); // two days
    const o3 = await order({ status: "CANCELLED", eventDate: "2026-12-05", pickupDate: "2026-12-06" });
    for (const o of [o1, o2, o3]) await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 } as never);
    const u = await itemUtilization("2026-12-01", "2026-12-10");
    expect(u.find((r) => r.name === "Castle")).toMatchObject({ units: 2, rentedUnitDays: 3, possibleUnitDays: 20, pct: 15 });
  });
});

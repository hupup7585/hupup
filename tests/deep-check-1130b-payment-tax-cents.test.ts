import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET, B12: an order paid in parts books exactly its sales tax (each payment's tax share was
   rounded on its own: two payments of $51.01 booked 768 cents tax for 767 charged). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { recordBookingPayment } from "@/lib/books";

describe("deep check 11:58 B12", () => {
  it("two payments of 5101 on a 10202 order (tax 767, delivery 1000): tax 767, delivery 1000, rental 8435", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 8435, deliveryFeeCents: 1000, taxCents: 767, totalCents: 10202, deliveryAddress: "5 Main St, Monroe" }).returning();
    await recordBookingPayment(o.id, 5101, "sola", "p1", "2026-12-01");
    await recordBookingPayment(o.id, 5101, "sola", "p2", "2026-12-02");
    const rows = (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id))).filter((e) => e.kind === "income");
    expect(rows).toHaveLength(2);
    const sum = (k: "taxCents" | "deliveryCents" | "rentalCents") => rows.reduce((s, e) => s + e[k], 0);
    expect([sum("taxCents"), sum("deliveryCents"), sum("rentalCents")]).toEqual([767, 1000, 8435]);
  });
});

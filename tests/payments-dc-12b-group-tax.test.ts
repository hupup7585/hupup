import { describe, expect, it, vi } from "vitest";

/* Payments deep check (Dec 2, 2026) item 12: the pay link / New booking side. With taxRounding "perBooking", the unpaid
   days of a booking get their tax rounded once (the last day takes the cent); per day (default) nothing changes; a
   paid day is never touched; running it again changes nothing. In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { ensureGroupPriced } from "@/lib/order-pricing";

let n = 0;
async function booking() {
  const ids: number[] = [];
  for (let i = 0; i < 3; i++) {
    n++;
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "WEB", eventDate: `2028-01-${String(n).padStart(2, "0")}`, pickupDate: `2028-01-${String(n + 1).padStart(2, "0")}`, subtotalCents: 3333, deliveryFeeCents: 0, taxPercent: "8.125", taxCents: 271, totalCents: 3604 }).returning();
    ids.push(o.id);
  }
  await db.update(schema.orders).set({ paymentGroupId: ids[0] }).where(inArray(schema.orders.id, ids));
  return ids;
}
const taxes = async (ids: number[]) => (await db.select().from(schema.orders).where(inArray(schema.orders.id, ids))).sort((a, b) => a.id - b.id).map((o) => [o.taxCents, o.totalCents]);

describe("group tax rounding", () => {
  it("per day (default): unchanged", async () => {
    const ids = await booking();
    await ensureGroupPriced(ids);
    expect(await taxes(ids)).toEqual([[271, 3604], [271, 3604], [271, 3604]]);
  });

  it("per booking: $8.12 in all, the last day 1 cent less; again = no change; a paid day is left alone", async () => {
    await saveSetting("taxRounding" as never, "perBooking" as never);
    try {
      const ids = await booking();
      await ensureGroupPriced(ids);
      expect(await taxes(ids)).toEqual([[271, 3604], [271, 3604], [270, 3603]]);
      await ensureGroupPriced(ids);
      expect(await taxes(ids)).toEqual([[271, 3604], [271, 3604], [270, 3603]]);
      const ids2 = await booking();
      await db.update(schema.orders).set({ paidCents: 3604, status: "CONFIRMED" }).where(eq(schema.orders.id, ids2[2]));
      await ensureGroupPriced(ids2);
      expect(await taxes(ids2)).toEqual([[271, 3604], [271, 3604], [271, 3604]]); // two unpaid days: $5.42 either way
    } finally {
      await saveSetting("taxRounding" as never, "perDay" as never);
    }
  });
});

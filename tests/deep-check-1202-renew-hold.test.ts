import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Dec 2, 2026, item 3 (H): renewing the payment hold overwrote the end time, so a longer hold already running
   (the closing line's hold to Saturday night, the approved-card keep, a staff extension) was cut back to 10 minutes.
   Now the later of the two is kept. In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { renewPaymentHold } from "@/lib/ivr/flow";

let pid = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Bounce", sortOrder: 1, active: true }).returning();
  pid = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 5, active: true }).returning())[0].id;
});
async function pending(holdMs: number) {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", holdExpiresAt: new Date(Date.now() + holdMs), totalCents: 10000 } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: pid, qty: 1, unitPriceCents: 10000, name: "Castle" } as never);
  return o.id;
}
const hold = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].holdExpiresAt!.getTime();

describe("deep check Dec 2 item 3: a renewal never shortens a hold", () => {
  it("a hold 3 hours away stays 3 hours away after a 10-minute renewal", async () => {
    const id = await pending(3 * 3600_000);
    const before = await hold(id);
    expect(await renewPaymentHold([id], 10)).toEqual([]);
    expect(await hold(id)).toBe(before);
  });
  it("a hold 2 minutes away becomes 10 minutes away", async () => {
    const id = await pending(2 * 60_000);
    const t0 = Date.now();
    expect(await renewPaymentHold([id], 10)).toEqual([]);
    const after = await hold(id);
    expect(after).toBeGreaterThanOrEqual(t0 + 10 * 60_000 - 1000);
    expect(after).toBeLessThan(t0 + 11 * 60_000);
  });
});

import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58 U40: a key press brings an ended phone cart hold back only if its items are still free
   (another customer may have booked the last unit while it did not count). Still free, or still running: renewed as
   before (box 30: while the caller presses keys the cart never runs out). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { keepCartHeld } from "@/lib/orders";

async function setup(tag: string, taken: boolean, endedMinutesAgo: number) {
  const [c] = await db.insert(schema.categories).values({ name: `Bounce ${tag}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${tag}`, priceCents: 20000, quantity: 1 }).returning();
  const [mine] = await db.insert(schema.orders).values({ status: "HOLD", channel: "PHONE", eventDate: "2027-09-14", pickupDate: "2027-09-15", holdExpiresAt: new Date(Date.now() - endedMinutesAgo * 60_000) }).returning();
  await db.insert(schema.orderItems).values({ orderId: mine.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  if (taken) {
    const [other] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-09-14", pickupDate: "2027-09-15" }).returning();
    await db.insert(schema.orderItems).values({ orderId: other.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  }
  return mine.id;
}
const endOf = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].holdExpiresAt!.getTime();

describe("U40: key press and an ended cart hold", () => {
  it("the last unit was booked by someone else meanwhile: not brought back", async () => {
    const id = await setup("u40a", true, 2);
    await keepCartHeld([id], { keyPressed: true });
    expect(await endOf(id)).toBeLessThan(Date.now());
    const lines = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id));
    expect(lines).toHaveLength(1); // nothing removed: the hold check and the tidy-up handle it
  });
  it("still free: brought back (box 30)", async () => {
    const id = await setup("u40b", false, 2);
    await keepCartHeld([id], { keyPressed: true });
    expect(await endOf(id)).toBeGreaterThan(Date.now());
  });
  it("a running hold is renewed; without a key press an ended one is not", async () => {
    const running = await setup("u40c", false, -3);
    await keepCartHeld([running]);
    expect(await endOf(running)).toBeGreaterThan(Date.now() + 5 * 60_000);
    const ended = await setup("u40d", false, 2);
    await keepCartHeld([ended]);
    expect(await endOf(ended)).toBeLessThan(Date.now());
  });
});

// Abraham's Dec 3, 2026 phone batch changed the starting value; this file checks the behavior before it
import { beforeAll as batchBefore } from "vitest";
batchBefore(async () => {
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("cartHoldP30" as never, false as never); // P30 (Dec 3, 2026): this test checks the behavior before it
});

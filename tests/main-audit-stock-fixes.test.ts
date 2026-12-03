import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* Main's audit (Dec 3, 2026), items 2 and 3: New Booking's "available" number uses the save's own check while
 * accessories or cleaning days are on; the Admin re-activation locks the order row before the stock (no deadlock). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { availabilityFor } from "@/app/admin/(app)/pos/actions";

let slide = 0;
beforeAll(async () => {
  const [cat] = await db.insert(schema.categories).values({ name: "Slides", sortOrder: 1, active: true }).returning();
  slide = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Audit Slide", priceCents: 1, quantity: 1, active: true, sortOrder: 1 }).returning())[0].id;
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-09-08", pickupDate: "2027-09-09", subtotalCents: 1 }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: slide, qty: 1, unitPriceCents: 1 });
});

describe("Main's audit 2: New Booking's number matches the save while cleaning days are on", () => {
  it("Monday's booking would need its cleaning days through Thursday, where the slide is out: 0, not 1", async () => {
    expect((await availabilityFor("2027-09-06"))[slide]).toBe(1); // switches off: as today
    await saveSetting("rentalBuffersOn" as never, true as never);
    await saveSetting("rentalBufferDays" as never, JSON.stringify({ [slide]: 2 }) as never);
    try {
      expect((await availabilityFor("2027-09-06"))[slide]).toBe(0);
    } finally {
      await saveSetting("rentalBuffersOn" as never, false as never);
      await saveSetting("rentalBufferDays" as never, "" as never);
    }
  });
});

describe("Main's audit 3: the re-activation locks the order row before the stock", () => {
  it("the FOR UPDATE on the order comes before lockStock", () => {
    const s = readFileSync("src/app/admin/(app)/orders/actions.ts", "utf8");
    const row = s.indexOf("SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE");
    expect(row).toBeGreaterThan(0);
    expect(s.indexOf("await lockStock(tx, ids)", row)).toBeGreaterThan(row);
  });
});

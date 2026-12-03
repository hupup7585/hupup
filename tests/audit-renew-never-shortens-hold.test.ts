import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Long list A audit (Dec 3, 2026): renewing a phone payment hold never shortens it. A closing-line hold kept to Mutze
   Shabbos plus two hours was cut to the link's 10 minutes when the text failed or the card was declined, and the items
   were released over Shabbos although the caller heard they were reserved. Before the fix the first test failed. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }), sendOrderText: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { renewPaymentHold } from "@/lib/ivr/flow";

async function heldUntil(at: Date) {
  const [c] = await db.insert(schema.categories).values({ name: `Bounce ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${Math.random()}`, priceCents: 30000, quantity: 1 }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-08-18", pickupDate: "2027-08-19", holdExpiresAt: at, subtotalCents: 2000, totalCents: 2000 }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 1000 });
  return o.id;
}
const end = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].holdExpiresAt!.getTime();

describe("audit: a payment hold renewal never shortens a hold", () => {
  it("a closing-line hold 30 hours away keeps its end", async () => {
    const far = new Date(Date.now() + 30 * 3600_000);
    const id = await heldUntil(far);
    expect(await renewPaymentHold([id], 10)).toEqual([]);
    expect(Math.abs((await end(id)) - far.getTime())).toBeLessThan(1000);
  });
  it("a hold ending in 2 minutes is still lengthened to the link minutes", async () => {
    const id = await heldUntil(new Date(Date.now() + 2 * 60_000));
    await renewPaymentHold([id], 10);
    expect(await end(id)).toBeGreaterThan(Date.now() + 9 * 60_000);
  });
  it("the email-failed On Hold also keeps the longer end", () => {
    const src = readFileSync("src/lib/ivr/flow.ts", "utf8");
    expect(src).toMatch(/status: "ON_HOLD", holdExpiresAt: sql`GREATEST\(/);
  });
});

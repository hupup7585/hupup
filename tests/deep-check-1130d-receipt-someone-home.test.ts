import { describe, expect, it, vi } from "vitest";
/* Deep check Nov 30 03:00 Z16 (item 28.1): the receipt email of a delivered booking ends its delivery details with
   "Please make sure someone is home to receive it."; a pickup-only booking does not. Z15: written "Shabbos". */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
import { db, schema } from "@/lib/db";
import { receiptGrouping } from "@/lib/phone-receipt";
const LINE = "Please make sure someone is home to receive it.";
async function order(address: string | null, eventDate: string, pickupDate: string) {
  const [c] = await db.insert(schema.categories).values({ name: `Bounce ${Math.random()}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${Math.random()}`, priceCents: 20000, quantity: 1 }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate, pickupDate, deliveryAddress: address, subtotalCents: 20000, totalCents: 20000, paidCents: 20000 }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return o.id;
}
describe("Z16 / Z15: receipt email", () => {
  it("delivered booking: ends with the someone-home line, once; written Shabbos", async () => {
    const t = (await receiptGrouping(await order("12 Forest Road, Monroe, NY 10950", "2026-12-11", "2026-12-13"), 20000))!;
    expect(t.trimEnd().endsWith(LINE)).toBe(true);
    expect(t.split(LINE)).toHaveLength(2);
    expect(t).not.toMatch(/Shabbes/);
  });
  it("no delivery address: no someone-home line", async () => {
    const t = (await receiptGrouping(await order(null, "2026-12-16", "2026-12-17"), 20000))!;
    expect(t).not.toContain(LINE);
  });
});

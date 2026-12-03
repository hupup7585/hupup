import { describe, expect, it, vi } from "vitest";

/* Main plan row 24, WF-33 coupons: already built (WF-6-8, src/lib/coupons.ts, switch couponsOn, Off). Acceptance only:
   Off = no coupon works and nothing changes; On = only the order a coupon is added to changes, once. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { addDiscount } from "@/lib/order-discounts";
import { findCoupon } from "@/lib/coupons";

const set = (k: string, v: unknown) => saveSetting(k as never, v as never);
async function order() {
  const [cat] = await db.insert(schema.categories).values({ name: `Coupon ${Math.random()}` }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Coupon Castle", priceCents: 20000, quantity: 5 }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2031-06-02", pickupDate: "2031-06-03", subtotalCents: 20000, deliveryFeeCents: 1000, taxPercent: "0", taxCents: 0, totalCents: 21000 }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  return o.id;
}
const discounts = async (id: number) => (await db.select().from(schema.orderServices).where(eq(schema.orderServices.orderId, id))).map((s) => s.amountCents);
const input = (coupon: string) => ({ type: "amount" as const, value: "", lineId: "order", afterDelivery: false, reason: "", coupon });

describe("coupons (exists): acceptance", () => {
  it("Off by default: a listed code is refused and the order is unchanged", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).couponsOn).toBe(false);
    await set("couponCodes", "SAVE10 = 10%");
    const id = await order();
    await expect(addDiscount(id, input("SAVE10") as never, null)).rejects.toThrow(/Coupons are off/);
    expect(await discounts(id)).toEqual([]);
  });
  it("On: only the order it is added to changes, by the listed amount, and only once", async () => {
    await set("couponsOn", true);
    const a = await order();
    const b = await order();
    expect((await addDiscount(a, input("save10") as never, null)).cents).toBe(2000);
    await expect(addDiscount(a, input("SAVE10") as never, null)).rejects.toThrow(/already on this order/);
    expect(await discounts(a)).toEqual([-2000]);
    expect(await discounts(b)).toEqual([]);
    expect(findCoupon({ couponsOn: true, couponCodes: "OLD = $5 until 2030-01-01" }, "old", "2031-01-01")).toEqual({ ok: false, message: "The coupon OLD ended on 2030-01-01." });
    await set("couponsOn", false);
  });
});

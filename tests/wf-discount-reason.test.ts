import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-6-13 (Website-First p.7: "require a reason and permission for manual price/tax override", Dec 3, 2026).
   Owner switch "Every discount needs a reason" (overrideReasonRequiredOn), default Off = the reason is optional. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { DISCOUNT_REASON_NEEDED, discountReasonRefusal, listDiscounts } from "@/lib/order-discounts";
import { addDiscountAction } from "@/app/admin/(app)/orders/[id]/discount-actions";

let orderId = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.customers).values({ name: "Reason", phone: "+18455550444" }).returning();
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping balloons" }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 15000, quantity: 5 }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", customerId: c.id, eventDate: "2027-02-09", pickupDate: "2027-02-10", subtotalCents: 15000, deliveryFeeCents: 1000, taxPercent: "8.125", taxCents: 1300, totalCents: 17300 }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 15000 });
  orderId = o.id;
});

const add = (reason: string) => addDiscountAction(orderId, { type: "amount", value: "10", lineId: "", afterDelivery: false, reason });

describe("every discount needs a reason (WF-6-13, switch Off by default)", () => {
  it("Off: a discount without a reason is saved, as today", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).overrideReasonRequiredOn).toBe(false);
    expect(discountReasonRefusal({}, "")).toBeNull();
    expect((await add("")).ok).toBe(true);
    expect((await listDiscounts(orderId)).length).toBe(1);
  });
  it("On: no reason = refused and nothing saved; with a reason it is saved", async () => {
    await saveSetting("overrideReasonRequiredOn" as never, true as never);
    try {
      const no = await add("  ");
      expect(no.ok).toBe(false);
      expect(no.message).toBe(DISCOUNT_REASON_NEEDED);
      expect((await listDiscounts(orderId)).length).toBe(1);
      expect((await add("Returning customer")).ok).toBe(true);
      expect((await listDiscounts(orderId)).map((d) => d.reason)).toContain("Returning customer");
    } finally {
      await saveSetting("overrideReasonRequiredOn" as never, false as never);
    }
  });
});

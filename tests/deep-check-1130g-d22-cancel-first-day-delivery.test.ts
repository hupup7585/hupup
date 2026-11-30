import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 17:58 D22: a booking of two days carries its one delivery charge on its first day. Staff
   cancelling day 1 in Admin left day 2 priced with no delivery, so its payment link charged no delivery at all. The
   booking's waiting, unpaid days are now priced again together and the new first day carries the charge. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async (address: string | null) => (!address ? { ok: false, reason: "no_address" } : { ok: true, zone: "KJ", feeCents: 1000, kind: "local" }),
}));
vi.mock("@/lib/address-checks", async (orig) => ({ ...(await orig<typeof import("@/lib/address-checks")>()), noteAddressCheck: async () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { ensurePriced } from "@/lib/order-pricing";
import { updateStatusAction } from "@/app/admin/(app)/orders/actions";

describe("D22 cancelling a booking's first day moves the delivery charge", () => {
  it("day 2 is priced again with the delivery charge", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Bounce Houses", sortOrder: 1, active: true }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 5, active: true }).returning();
    const addr = "5 Forest Rd, Kiryas Joel, NY 10950";
    const mk = async (d: string) => {
      const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "ADMIN", eventDate: d, pickupDate: d, subtotalCents: 10000, deliveryAddress: addr, holdExpiresAt: new Date(Date.now() + 600_000) }).returning();
      await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
      return o.id;
    };
    const d1 = await mk("2027-07-12");
    const d2 = await mk("2027-07-14");
    await db.update(schema.orders).set({ paymentGroupId: d1 }).where(eq(schema.orders.id, d1));
    await db.update(schema.orders).set({ paymentGroupId: d1 }).where(eq(schema.orders.id, d2));
    await ensurePriced(d1);
    await ensurePriced(d2);
    const fee = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].deliveryFeeCents;
    expect(await fee(d1)).toBeGreaterThan(0);
    expect(await fee(d2)).toBe(0);
    const r = await updateStatusAction(d1, "CANCELLED", "customer changed plans");
    expect(r.ok).toBe(true);
    expect(await fee(d2)).toBeGreaterThan(0);
  });
});

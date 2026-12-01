import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29, 2026 05:58 (03:00 list T25): a Confirmed order moved to Payment pending or Hold gets a live hold
   end (it kept none, so its items stayed reserved for good and the ended-hold job never freed them). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }), sendOrderText: async () => ({ sent: true }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireAdmin: async () => ({ userId: null, role: "owner" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { updateStatusAction } from "@/app/admin/(app)/orders/actions";

const ended = new Date(Date.now() - 3600_000);
async function shared() {
  const g = `maze-${Math.random()}`;
  const [c] = await db.insert(schema.categories).values({ name: `Bounce ${Math.random()}`, sortOrder: 1 }).returning();
  const [a, b] = await db
    .insert(schema.products)
    .values([
      { categoryId: c.id, name: "Castle red", priceCents: 30000, quantity: 1, stockGroup: g },
      { categoryId: c.id, name: "Castle blue", priceCents: 40000, quantity: 1, stockGroup: g },
    ])
    .returning();
  return [a.id, b.id];
}
async function order(status: "PENDING_PAYMENT" | "CANCELLED", pids: number[]) {
  const [o] = await db.insert(schema.orders).values({ status, channel: "PHONE", eventDate: "2027-08-18", pickupDate: "2027-08-19", holdExpiresAt: ended, subtotalCents: 2000, totalCents: 2000 }).returning();
  await db.insert(schema.orderItems).values(pids.map((p) => ({ orderId: o.id, productId: p, qty: 1, unitPriceCents: 1000 })));
  return o.id;
}
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];


describe("deep check 03:00 T25: Payment pending or Hold always has a live end", () => {
  for (const to of ["PENDING_PAYMENT", "HOLD"] as const) {
    it(`Confirmed -> ${to}: a hold end in the future (not reserved for good)`, async () => {
      const [a] = await shared();
      const id = await order("PENDING_PAYMENT", [a]);
      await db.update(schema.orders).set({ status: "CONFIRMED", holdExpiresAt: null }).where(eq(schema.orders.id, id));
      expect((await updateStatusAction(id, to, "test")).ok).toBe(true);
      const o = await get(id);
      expect(o.status).toBe(to);
      expect(o.holdExpiresAt).not.toBeNull();
      expect(o.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now());
      expect(o.holdExpiresAt!.getTime()).toBeLessThan(Date.now() + 24 * 3600_000);
    });
  }
  // Dec 1, 2026 (Hark for Abraham, payments bug 5): Needs attention -> Payment pending gets a live hold end too
  it("Needs attention -> Payment pending: a hold end in the future (not reserved for good)", async () => {
    const [a] = await shared();
    const id = await order("PENDING_PAYMENT", [a]);
    await db.update(schema.orders).set({ status: "NEEDS_ATTENTION", holdExpiresAt: null }).where(eq(schema.orders.id, id));
    expect((await updateStatusAction(id, "PENDING_PAYMENT", "test")).ok).toBe(true);
    const o = await get(id);
    expect(o.status).toBe("PENDING_PAYMENT");
    expect(o.holdExpiresAt!.getTime()).toBeGreaterThan(Date.now());
    expect(o.holdExpiresAt!.getTime()).toBeLessThan(Date.now() + 24 * 3600_000);
  });
  it("a hold that is still running keeps its own end", async () => {
    const [a] = await shared();
    const id = await order("PENDING_PAYMENT", [a]);
    const end = new Date(Date.now() + 5 * 60_000);
    await db.update(schema.orders).set({ status: "HOLD", holdExpiresAt: end }).where(eq(schema.orders.id, id));
    expect((await updateStatusAction(id, "PENDING_PAYMENT", "test")).ok).toBe(true);
    expect((await get(id)).holdExpiresAt!.getTime()).toBe(end.getTime());
  });
});

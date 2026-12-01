import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 21:00 E1 / E2 (money): a booking of several days carries ONE delivery charge, on its first
   live day. D22 moved it forward when day 1 was cancelled, but nothing moved it back:
   E1: staff cancel day 1, then put it back to Payment pending -> day 1 and day 2 both charged delivery.
   E2: "Check availability again" finds every item of the released day 1 taken -> day 1 is cancelled with its charge
       set to 0, and day 2 (priced as a second day) charged no delivery at all. */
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
import { holdAgain } from "@/lib/late-payment";

const addr = "5 Forest Rd, Kiryas Joel, NY 10950";
const fee = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

async function booking(qty: number, d1Date: string, d2Date: string, hold: Date) {
  const [c] = await db.insert(schema.categories).values({ name: `Bounce Houses ${d1Date}`, sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${d1Date}`, priceCents: 10000, quantity: qty, active: true }).returning();
  const mk = async (d: string) => {
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: d, pickupDate: d, subtotalCents: 10000, deliveryAddress: addr, holdExpiresAt: hold }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
    return o.id;
  };
  const d1 = await mk(d1Date);
  const d2 = await mk(d2Date);
  await db.update(schema.orders).set({ paymentGroupId: d1 }).where(eq(schema.orders.id, d1));
  await db.update(schema.orders).set({ paymentGroupId: d1 }).where(eq(schema.orders.id, d2));
  await ensurePriced(d1);
  await ensurePriced(d2);
  return { d1, d2, p };
}

describe("E1 / E2 one delivery charge per booking, whichever way a day moves", () => {
  it("E1: a cancelled day 1 put back takes the charge back; day 2 loses it (never twice)", async () => {
    const { d1, d2 } = await booking(5, "2027-07-12", "2027-07-14", new Date(Date.now() + 600_000));
    expect((await updateStatusAction(d1, "CANCELLED", "customer changed plans")).ok).toBe(true);
    expect((await fee(d2)).deliveryFeeCents).toBeGreaterThan(0);
    expect((await updateStatusAction(d1, "PENDING_PAYMENT", "customer wants it after all")).ok).toBe(true);
    const a = await fee(d1);
    const b = await fee(d2);
    expect(a.deliveryFeeCents).toBeGreaterThan(0);
    expect(b.deliveryFeeCents).toBe(0);
  });

  it("E1: ensurePriced alone corrects a later day that still carries the charge", async () => {
    const { d1, d2 } = await booking(5, "2027-08-02", "2027-08-04", new Date(Date.now() + 600_000));
    const f = (await fee(d1)).deliveryFeeCents;
    // the state the bug left behind: both days carry it
    await db.update(schema.orders).set({ deliveryFeeCents: f, totalCents: (await fee(d2)).totalCents! + f }).where(eq(schema.orders.id, d2));
    await ensurePriced(d2);
    expect((await fee(d2)).deliveryFeeCents).toBe(0);
    expect((await fee(d1)).deliveryFeeCents).toBe(f);
  });

  it("E2: Check availability again empties day 1 -> day 2 carries the charge", async () => {
    const past = new Date(Date.now() - 60_000);
    const { d1, d2, p } = await booking(1, "2027-09-06", "2027-09-08", past);
    // the clock released day 1 (day 2 is still held, e.g. after "Choose this option"); someone else booked the only
    // unit for day 1
    await db.update(schema.orders).set({ status: "CANCELLED" }).where(eq(schema.orders.id, d1));
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() + 600_000) }).where(eq(schema.orders.id, d2));
    expect((await fee(d2)).deliveryFeeCents).toBe(0);
    const [other] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-09-06", pickupDate: "2027-09-06", subtotalCents: 10000, deliveryAddress: addr }).returning();
    await db.insert(schema.orderItems).values({ orderId: other.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
    await holdAgain([d1, d2], d1);
    const a = await fee(d1);
    const b = await fee(d2);
    expect(a.status).toBe("CANCELLED");
    expect(b.status).toBe("PENDING_PAYMENT");
    expect(b.deliveryFeeCents).toBeGreaterThan(0);
  });
});

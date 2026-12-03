import { beforeAll, describe, expect, it, vi } from "vitest";

/*
 * New plan WF-35 (Website-First p7 §6, p10 test 9): "Raise a price: a paid order keeps its old price; a new quote shows
 * the new price." Switch lockLinePricesWhenConfirmed, Off = today (every change reprices). Paddle boat rule from Q29.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({ ...(await orig<typeof import("@/lib/delivery-areas")>()), deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { editOrderItems, refreshOrderTotals, reserveItem } from "@/lib/orders";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDefs } from "@/lib/config-registry";

let boat = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  boat = (await db.insert(schema.products).values({ categoryId: c.id, name: "Paddle Boat", priceCents: 6000, quantity: 40, active: true }).returning())[0].id;
});
const lines = async (id: number) => (await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id))).sort((a, b) => a.id - b.id).map((l) => [l.qty, l.unitPriceCents]);
const order = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
async function threeBoats(date: string) {
  const r = await reserveItem({ orderId: null, productId: boat, qty: 3, eventDate: date, channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000) });
  if (!r.ok) throw new Error("not booked");
  return r.orderId;
}
async function prices(first: number, later: number) {
  await saveSetting("paddleBoatPriceCents" as never, String(first) as never);
  await saveSetting("paddleBoatLaterPriceCents" as never, String(later) as never);
  await saveSetting("paddleBoatLaterFrom" as never, "3" as never);
}

describe("WF-35: confirmed or paid orders keep their prices (switch, Off = today)", () => {
  it("is an Admin switch, Off to start", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).lockLinePricesWhenConfirmed).toBe(false);
    expect(configDefs().find((d) => d.key === "lockLinePricesWhenConfirmed")?.mode).toBe("edit");
  });

  it("Off (today): a price change reprices a confirmed order when it is recalculated", async () => {
    await saveSetting("lockLinePricesWhenConfirmed" as never, false as never);
    await prices(6000, 4500);
    const id = await threeBoats("2027-07-05");
    await db.update(schema.orders).set({ status: "CONFIRMED", paidCents: 16500 }).where(eq(schema.orders.id, id));
    await prices(7000, 5000);
    await refreshOrderTotals(id);
    expect(await lines(id)).toEqual([[2, 7000], [1, 5000]]);
    await prices(6000, 4500);
  });

  it("On: a confirmed and paid order keeps its lines and subtotal; a new booking gets the new price", async () => {
    await saveSetting("lockLinePricesWhenConfirmed" as never, true as never);
    await prices(6000, 4500);
    const id = await threeBoats("2027-07-06");
    const before = await order(id);
    await db.update(schema.orders).set({ status: "CONFIRMED", paidCents: before.subtotalCents }).where(eq(schema.orders.id, id));
    await prices(7000, 5000);
    await refreshOrderTotals(id);
    expect(await lines(id)).toEqual([[2, 6000], [1, 4500]]);
    expect((await order(id)).subtotalCents).toBe(before.subtotalCents);
    const fresh = await threeBoats("2027-07-07");
    expect(await lines(fresh)).toEqual([[2, 7000], [1, 5000]]);
    await prices(6000, 4500);
  });

  it("On: an order still waiting for payment (nothing paid) is priced again, as today", async () => {
    await saveSetting("lockLinePricesWhenConfirmed" as never, true as never);
    await prices(6000, 4500);
    const id = await threeBoats("2027-07-08");
    await prices(7000, 5000);
    await refreshOrderTotals(id);
    expect(await lines(id)).toEqual([[2, 7000], [1, 5000]]);
    await prices(6000, 4500);
    await saveSetting("lockLinePricesWhenConfirmed" as never, false as never);
  });

  it("audit D: On, an edit of a paid order's items keeps the paddle boat tiers (never one price for all)", async () => {
    await saveSetting("lockLinePricesWhenConfirmed" as never, true as never);
    await prices(6000, 4500);
    const r = await reserveItem({ orderId: null, productId: boat, qty: 7, eventDate: "2027-07-12", channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000) });
    if (!r.ok) throw new Error("not booked");
    const before = await order(r.orderId);
    await db.update(schema.orders).set({ status: "CONFIRMED", paidCents: before.subtotalCents }).where(eq(schema.orders.id, r.orderId));
    const e = await editOrderItems(r.orderId, { items: [{ productId: boat, qty: 7 }], eventDate: "2027-07-12", pickupDate: "2027-07-13" });
    expect(e.ok).toBe(true);
    expect(await lines(r.orderId)).toEqual([[2, 6000], [5, 4500]]);
    expect((await order(r.orderId)).subtotalCents).toBe(before.subtotalCents);
    await saveSetting("lockLinePricesWhenConfirmed" as never, false as never);
  });
});

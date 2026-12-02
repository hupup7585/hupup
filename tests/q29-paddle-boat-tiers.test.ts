import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Q29 final (Hark for Abraham, Dec 2, 2026): paddle boats per order: boats 1-2 at $60 each, boat 3 and after at $45 each
 * (7 boats = $345). Both prices and where the lower price starts are in Admin. Normal item pricing, never a discount
 * (outside the combine rules). Web (pay page from the saved lines), staff booking (live total) and phone (the cart adds
 * to the same saved order) all use the same lines.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/delivery-areas", async (orig) => ({
  ...(await orig<typeof import("@/lib/delivery-areas")>()),
  deliveryQuote: async () => ({ ok: true, zone: "Monroe", feeCents: 0, kind: "area" }),
}));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { paddleSplit, refreshOrderTotals, reserveItem } from "@/lib/orders";
import { quoteBooking } from "@/lib/order-pricing";
import { saveSetting } from "@/lib/settings";

let boat = 0;
beforeAll(async () => {
  const [c] = await db.insert(schema.categories).values({ name: "Paddle Boats", ivrDigit: 3, sortOrder: 3, active: true }).returning();
  boat = (await db.insert(schema.products).values({ categoryId: c.id, name: "Paddle Boat", priceCents: 6000, quantity: 20, active: true }).returning())[0].id;
});
const lines = async (id: number) => (await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id))).sort((a, b) => a.id - b.id).map((l) => [l.qty, l.unitPriceCents]);
const sub = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("Q29: paddle boats, $60 for boats 1-2, $45 from boat 3", () => {
  it("7 boats = $345 (2 x $60 + 5 x $45), saved as one line per price", async () => {
    const r = await reserveItem({ orderId: null, productId: boat, qty: 7, eventDate: "2027-06-07", channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(await lines(r.orderId)).toEqual([[2, 6000], [5, 4500]]);
    expect((await sub(r.orderId)).subtotalCents).toBe(34500);
    expect((await sub(r.orderId)).offerNote).toBeNull(); // not a discount
  });

  it("boats added one at a time (the phone cart): 1 = $60, 2 = $120, 3 = $165", async () => {
    const first = await reserveItem({ orderId: null, productId: boat, qty: 1, eventDate: "2027-06-08", channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000) });
    if (!first.ok) throw new Error("no hold");
    const id = first.orderId;
    expect((await sub(id)).subtotalCents).toBe(6000);
    await reserveItem({ orderId: id, productId: boat, qty: 1, eventDate: "2027-06-08", channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000) });
    expect((await sub(id)).subtotalCents).toBe(12000);
    await reserveItem({ orderId: id, productId: boat, qty: 1, eventDate: "2027-06-08", channel: "PHONE", status: "HOLD", holdExpiresAt: new Date(Date.now() + 600_000) });
    expect((await sub(id)).subtotalCents).toBe(16500);
    expect(await lines(id)).toEqual([[2, 6000], [1, 4500]]);
    // a boat taken off: back to 2 x $60, no empty line left
    const [later] = (await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, id))).filter((l) => l.unitPriceCents === 4500);
    await db.delete(schema.orderItems).where(eq(schema.orderItems.id, later.id));
    await refreshOrderTotals(id);
    expect(await lines(id)).toEqual([[2, 6000]]);
    expect((await sub(id)).subtotalCents).toBe(12000);
  });

  it("the staff booking screen's live total matches the saved order", async () => {
    const q = await quoteBooking({ items: [{ productId: boat, qty: 7 }], eventDate: "2027-06-09", thuSun: false, phone: null, address: "1 Main St, Monroe, NY 10950" });
    expect(q.itemsCents).toBe(34500);
    expect(q.offerCents).toBe(0);
  });

  it("both prices and the boat the lower price starts from are Admin settings", async () => {
    const { configDef } = await import("@/lib/config-registry");
    for (const k of ["paddleBoatPriceCents", "paddleBoatLaterPriceCents", "paddleBoatLaterFrom"]) expect(configDef(k)).toMatchObject({ mode: "edit", group: "Offers and discounts", type: "int" });
    await saveSetting("paddleBoatPriceCents" as never, "6500" as never);
    await saveSetting("paddleBoatLaterPriceCents" as never, "4000" as never);
    await saveSetting("paddleBoatLaterFrom" as never, "4" as never);
    const q = await quoteBooking({ items: [{ productId: boat, qty: 5 }], eventDate: "2027-06-10", thuSun: false, phone: null, address: "1 Main St, Monroe, NY 10950" });
    expect(q.itemsCents).toBe(3 * 6500 + 2 * 4000);
    await saveSetting("paddleBoatPriceCents" as never, "" as never);
    await saveSetting("paddleBoatLaterPriceCents" as never, "4500" as never);
    await saveSetting("paddleBoatLaterFrom" as never, "3" as never);
  });

  it("the split counts boats in the order added, across the whole order", () => {
    expect([...paddleSplit([{ productId: 1, qty: 1 }, { productId: 2, qty: 3 }], { from: 3 })]).toEqual([[1, { first: 1, later: 0 }], [2, { first: 1, later: 2 }]]);
  });

  it("outside the discount combine rules (it is not in the list of discounts)", () => {
    expect(readFileSync("src/lib/discount-combine.ts", "utf8")).not.toMatch(/paddle/i);
  });
});

import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check A-08 and A-15 (Abraham, Dec 2, 2026, 8:40 PM ET): only Confirmed orders got equipment units. Items added
   to a Delivered or partly paid order had none (the unit calendar could double-book a unit), and taking a unit out of
   service warned only about Confirmed orders. Now every order that holds stock gets its units, and units already out
   with the customer are never moved. */
const mail = vi.hoisted(() => ({ sent: [] as string[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (_to: string, _s: string, body: string) => (mail.sent.push(body), { sent: true }), sendSms: async () => ({ sent: true }) }));
vi.mock("@/lib/owner-alert-routes", () => ({ ownerAlertEmail: async (_k: string, _to: string, _s: string, body: string) => (mail.sent.push(body), { sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { holdsUnits, setUnitStatus } from "@/lib/units";
import { setOrderStatus } from "@/lib/orders";

let product = 0;
const unitsOf = async (orderId: number) => (await db.select().from(schema.unitBookings).where(eq(schema.unitBookings.orderId, orderId))).map((r) => r.unitId);
const order = async (v: Partial<typeof schema.orders.$inferInsert>, qty = 1, day = "2030-06-04") => {
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: day, pickupDate: day, subtotalCents: 10000, ...v }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: product, qty, unitPriceCents: 10000 });
  return o.id;
};

beforeAll(async () => {
  process.env.ADMIN_EMAIL = "owner@example.com";
  const [c] = await db.insert(schema.categories).values({ name: "Bounce", sortOrder: 1, active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 4, active: true }).returning();
  product = p.id;
  await db.insert(schema.equipmentUnits).values([1, 2, 3, 4].map((n) => ({ productId: p.id, code: `A8-${n}`, status: "available" as const })));
});

describe("which orders hold units", () => {
  it("Confirmed, Needs attention, Delivered and a partly paid booking still to deliver; not an unpaid hold", () => {
    for (const s of ["CONFIRMED", "NEEDS_ATTENTION", "DELIVERED"]) expect(holdsUnits({ status: s }), s).toBe(true);
    expect(holdsUnits({ status: "PENDING_PAYMENT", paidCents: 5000, holdExpiresAt: null })).toBe(true);
    expect(holdsUnits({ status: "PENDING_PAYMENT", paidCents: 0, holdExpiresAt: new Date() })).toBe(false);
    expect(holdsUnits({ status: "HOLD" })).toBe(false);
    expect(holdsUnits({ status: "PICKED_UP" })).toBe(false);
  });
});

describe("A-08 / A-15: units for every order that holds stock", () => {
  it("a Delivered order gets units; units already out are never moved, an added item gets a new one", async () => {
    const id = await order({ status: "CONFIRMED" });
    await setOrderStatus(id, "CONFIRMED");
    const first = await unitsOf(id);
    expect(first).toHaveLength(1);
    await setOrderStatus(id, "DELIVERED");
    expect(await unitsOf(id)).toEqual(first);
    // an item added on Edit Order (add items only): the next status step or Edit Order tops it up
    await db.update(schema.orderItems).set({ qty: 2 }).where(eq(schema.orderItems.orderId, id));
    const { assignUnits } = await import("@/lib/units");
    await assignUnits(id);
    const after = await unitsOf(id);
    expect(after).toHaveLength(2);
    expect(after).toContain(first[0]);
  });
  it("a partly paid booking waiting for the rest gets its units; an unpaid one does not", async () => {
    const paid = await order({ paidCents: 5000, holdExpiresAt: null });
    await setOrderStatus(paid, "PENDING_PAYMENT", { holdExpiresAt: null });
    expect(await unitsOf(paid)).toHaveLength(1);
    const unpaid = await order({ paidCents: 0 });
    await setOrderStatus(unpaid, "PENDING_PAYMENT", { holdExpiresAt: new Date(Date.now() + 600_000) });
    expect(await unitsOf(unpaid)).toHaveLength(0);
  });
  it("taking a unit out of service moves a Delivered order's day, and warns when none is free", async () => {
    const day = "2030-06-11";
    const ids = [] as number[];
    for (const st of ["DELIVERED", "NEEDS_ATTENTION", "CONFIRMED"] as const) {
      const id = await order({ status: st }, 1, day);
      await setOrderStatus(id, st);
      ids.push(id);
    }
    const partly = await order({ paidCents: 2000, holdExpiresAt: null }, 1, day);
    await setOrderStatus(partly, "PENDING_PAYMENT", { holdExpiresAt: null });
    for (const id of [...ids, partly]) expect(await unitsOf(id), String(id)).toHaveLength(1);
    // all four units are taken that day: one out of service leaves an order without a unit, and the Owner is told
    const [u] = await unitsOf(ids[0]);
    mail.sent.length = 0;
    const r = await setUnitStatus(u, "damaged", "Torn seam", { userId: null, role: "owner" });
    expect(r.conflicts).toEqual([`Order number ${1000 + ids[0]} on ${day}`]);
    expect(mail.sent.join(" ")).toContain(`Order number ${1000 + ids[0]}`);
  });
  it("Edit Order and the driver's Delivered button use the same rule", () => {
    expect(readFileSync("src/app/admin/(app)/pos/edit-actions.ts", "utf8")).toMatch(/else if \(holdsUnits\(o\)\)[\s\S]{0,200}await assignUnits\(orderId\)/);
    expect(readFileSync("src/lib/delivery-stop-steps.ts", "utf8")).toMatch(/if \(to === "DELIVERED"\) await \(await import\("@\/lib\/units"\)\)\.assignUnits\(orderId, \{ quiet: true \}\)/);
  });
});

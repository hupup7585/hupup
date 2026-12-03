import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-5-12 (Website-First p.6, Dec 3, 2026): "After pickup, the unit cannot be assigned to a new booking until
   someone marks it Inspected, which is recorded with name and time." Switch inspectOnReturnOn, default Off. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ ok: true }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { assignUnits } from "@/lib/units";
import { awaitingInspection, recordCare } from "@/lib/unit-care";

let castle = 0;
let unitId = 0;
let customerId = 0;
const order = async (status: string, eventDate: string) =>
  (await db.insert(schema.orders).values({ status: status as never, channel: "POS", customerId, eventDate, pickupDate: eventDate, subtotalCents: 10000, totalCents: 10000 }).returning())[0].id;
const pickedUp = async (day: string) => {
  const id = await order("PICKED_UP", day);
  await db.insert(schema.unitBookings).values({ unitId, day, orderId: id });
  await db.insert(schema.orderStatusHistory).values({ orderId: id, fromStatus: "DELIVERED", toStatus: "PICKED_UP" });
  return id;
};
const unitsOf = async (orderId: number) => (await db.select().from(schema.unitBookings).where(eq(schema.unitBookings.orderId, orderId))).length;

beforeAll(async () => {
  customerId = (await db.insert(schema.customers).values({ name: "Inspect", phone: "+18455550999" }).returning())[0].id;
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 1, active: true, sortOrder: 1 }).returning())[0].id;
  unitId = (await db.insert(schema.equipmentUnits).values({ productId: castle, code: "CASTLE-01" }).returning())[0].id;
});

describe("inspect every unit after pickup (WF-5-12, switch Off by default)", () => {
  it("Off: a picked-up unit is given to the next booking, as today", async () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).inspectOnReturnOn).toBe(false);
    await pickedUp("2026-11-20");
    expect((await awaitingInspection()).size).toBe(0);
    const next = await order("CONFIRMED", "2027-07-06");
    await db.insert(schema.orderItems).values({ orderId: next, productId: castle, qty: 1, unitPriceCents: 10000 });
    expect((await assignUnits(next, { quiet: true })).assigned).toBe(1);
  });
  it("On: pickups before the switch was turned on count as inspected", async () => {
    await saveSetting("inspectOnReturnOn" as never, true as never);
    expect((await awaitingInspection()).size).toBe(0);
  });
  it("On: after a new pickup the unit waits; marking it Inspected (name and time kept) frees it", async () => {
    await pickedUp("2026-11-27");
    expect([...(await awaitingInspection()).keys()]).toEqual([unitId]);
    const next = await order("CONFIRMED", "2027-07-13");
    await db.insert(schema.orderItems).values({ orderId: next, productId: castle, qty: 1, unitPriceCents: 10000 });
    const r = await assignUnits(next, { quiet: true });
    expect(r.assigned).toBe(0);
    expect(r.missing.length).toBe(1);
    expect(await unitsOf(next)).toBe(0);
    await recordCare(unitId, "inspected", "All seams fine", 42);
    const log = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "unit.care_inspected"), eq(schema.auditLog.entityId, String(unitId))));
    expect(log[0].userId).toBe(42);
    expect(log[0].createdAt).toBeInstanceOf(Date);
    expect((await awaitingInspection()).size).toBe(0);
    expect((await assignUnits(next, { quiet: true })).assigned).toBe(1);
    await saveSetting("inspectOnReturnOn" as never, false as never);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan CR-A-253–255 + CR-16-3 (approved Dec 3, 2026): a Conflicts list on Equipment Units (unitConflictsOn, Off). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { listUnitConflicts, unitConflictsOn } from "@/lib/unit-conflicts";

const TODAY = "2027-05-01";

describe("CR-A-253 unit conflicts", () => {
  it("Off by default", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).unitConflictsOn).toBe(false);
    expect(unitConflictsOn({})).toBe(false);
    expect(readFileSync("src/app/admin/(app)/units/page.tsx", "utf8")).toMatch(/unitConflictsOn\(/);
  });
  it("lists a day short of a unit and a day on a unit that is not available; a full booking is not listed", async () => {
    const [cat] = await db.insert(schema.categories).values({ name: "Bounce" } as never).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 10000 } as never).returning();
    const [u1] = await db.insert(schema.equipmentUnits).values({ productId: p.id, code: "C-1" } as never).returning();
    const [u2] = await db.insert(schema.equipmentUnits).values({ productId: p.id, code: "C-2" } as never).returning();
    const mk = async (ev: string, pu: string, qty: number) => {
      const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: ev, pickupDate: pu, subtotalCents: 1, totalCents: 1 } as never).returning();
      await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty, unitPriceCents: 10000 });
      return o.id;
    };
    const full = await mk("2027-05-03", "2027-05-04", 1);
    await db.insert(schema.unitBookings).values({ unitId: u1.id, day: "2027-05-03", orderId: full });
    const short = await mk("2027-05-05", "2027-05-06", 2);
    await db.insert(schema.unitBookings).values({ unitId: u1.id, day: "2027-05-05", orderId: short });
    const bad = await mk("2027-05-07", "2027-05-08", 1);
    await db.insert(schema.unitBookings).values({ unitId: u2.id, day: "2027-05-07", orderId: bad });
    await db.update(schema.equipmentUnits).set({ status: "damaged" } as never).where(eq(schema.equipmentUnits.id, u2.id));
    const list = await listUnitConflicts(TODAY);
    expect(list.map((c) => [c.orderId, c.day, c.needed, c.booked, c.notAvailable])).toEqual([
      [short, "2027-05-05", 2, 1, 0],
      [bad, "2027-05-07", 1, 1, 1],
    ]);
    expect(list.some((c) => c.orderId === full)).toBe(false);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan CR-12-7 / CR-A-460 / CR-A-272 / CR-A-816 (approved Dec 3, 2026): the pickup return checklist
   (returnChecklistOn, Off). Marking a unit Missing takes it out of service and alerts the Owner; nothing is charged. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const alerts = vi.hoisted(() => [] as { id: string; subject: string; body: string }[]);
vi.mock("@/lib/owner-alert-routes", async (orig) => ({
  ...(await orig<typeof import("@/lib/owner-alert-routes")>()),
  ownerAlertEmail: async (id: string, _to: string, subject: string, body: string) => {
    alerts.push({ id, subject, body });
    return { sent: true };
  },
}));
vi.mock("@/lib/config", async (orig) => {
  const m = await orig<typeof import("@/lib/config")>();
  return { ...m, config: { ...m.config, adminEmail: () => "owner@example.test" } };
});

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { lastReturnCheck, returnChecklistOn, returnMarkOf, saveReturnCheck, ReturnCheckError, unitsOnOrder } from "@/lib/return-checklist";
import { setUnitStatus } from "@/lib/units";

let n = 0;
async function setup() {
  n++;
  const [cat] = await db.insert(schema.categories).values({ name: "Bounce" } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 10000 } as never).returning();
  const [u1] = await db.insert(schema.equipmentUnits).values({ productId: p.id, code: `C${n}-1` } as never).returning();
  const [u2] = await db.insert(schema.equipmentUnits).values({ productId: p.id, code: `C${n}-2` } as never).returning();
  const [o] = await db.insert(schema.orders).values({ status: "DELIVERED", channel: "PHONE", eventDate: "2026-11-01", pickupDate: "2026-11-02", subtotalCents: 1, totalCents: 1 } as never).returning();
  await db.insert(schema.unitBookings).values([{ unitId: u1.id, day: "2026-11-01", orderId: o.id }, { unitId: u2.id, day: "2026-11-01", orderId: o.id }]);
  return { o, u1, u2 };
}

describe("CR-12-7 return checklist", () => {
  it("Off by default; only the three marks", () => {
    expect((SETTING_DEFAULTS as Record<string, unknown>).returnChecklistOn).toBe(false);
    expect(returnChecklistOn({})).toBe(false);
    expect(returnMarkOf("missing")).toBe("missing");
    expect(returnMarkOf("constructor")).toBeNull();
  });
  it("every unit needs a mark; all returned changes nothing", async () => {
    const { o, u1, u2 } = await setup();
    expect((await unitsOnOrder(o.id)).map((u) => u.code)).toEqual([`C${n}-1`, `C${n}-2`]);
    await expect(saveReturnCheck(o.id, { [u1.id]: "returned" }, { userId: 5, name: "Driver" })).rejects.toBeInstanceOf(ReturnCheckError);
    alerts.length = 0;
    expect(await saveReturnCheck(o.id, { [u1.id]: "returned", [u2.id]: "returned" }, { userId: 5, name: "Driver" })).toEqual({ outOfService: [] });
    expect(alerts).toEqual([]);
    expect(await lastReturnCheck(o.id)).toEqual({ [u1.id]: "returned", [u2.id]: "returned" });
  });
  it("one unit Missing: out of service, a pickup problem, the Owner told, nothing charged", async () => {
    const { o, u1, u2 } = await setup();
    alerts.length = 0;
    const before = (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
    const r = await saveReturnCheck(o.id, { [u1.id]: "returned", [u2.id]: "missing" }, { userId: 5, name: "Driver" }, "not in the yard");
    expect(r.outOfService).toEqual([`C${n}-2 (Castle) missing`]);
    const [u] = await db.select().from(schema.equipmentUnits).where(eq(schema.equipmentUnits.id, u2.id));
    expect(u.status).toBe("missing");
    const [still] = await db.select().from(schema.equipmentUnits).where(eq(schema.equipmentUnits.id, u1.id));
    expect(still.status).toBe("available");
    const ev = await db.select().from(schema.deliveryEvents).where(and(eq(schema.deliveryEvents.orderId, o.id), eq(schema.deliveryEvents.stage, "problem")));
    expect(ev[0].note).toMatch(/-2 \(Castle\) missing\. not in the yard/);
    expect(alerts.map((a) => a.id)).toEqual(["delivery_problem"]);
    const after = (await db.select().from(schema.orders).where(eq(schema.orders.id, o.id)))[0];
    expect([after.totalCents, after.paidCents, after.refundedCents]).toEqual([before.totalCents, before.paidCents, before.refundedCents]);
  });
  it("the checklist role may only take a unit out (never put one back or into maintenance)", async () => {
    const { u1 } = await setup();
    await expect(setUnitStatus(u1.id, "maintenance", "x", { userId: 5, role: "pickup_check" })).rejects.toThrow(/Only the Owner/);
    await expect(setUnitStatus(u1.id, "available", "", { userId: 5, role: "pickup_check" })).rejects.toThrow(/Only the Owner/);
    await expect(setUnitStatus(u1.id, "damaged", "x", { userId: 5, role: "delivery" })).rejects.toThrow(/Only the Owner/);
  });
  it("the pickup stop shows it only while switched on; the action checks the switch and the driver's own stop", () => {
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).toMatch(/RC\.returnChecklistOn\(/);
    expect(page).toMatch(/stop === "pickup" && returnChecklist\.has\(o\.id\)/);
    const act = readFileSync("src/app/admin/deliveries/actions.ts", "utf8");
    expect(act).toMatch(/if \(!RC\.returnChecklistOn\(st\)\)/);
    expect(act).toMatch(/isMyStop\(full\.order, "pickup", staff\.userId\)/);
  });
});

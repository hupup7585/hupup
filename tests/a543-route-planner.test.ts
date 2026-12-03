import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin routing: WF-146 CR-B98 CR-B100 CR-B101 CR-B127 A543-A588.
   routePlannerOn Off by default; estimates only from saved map points (no paid map service); nothing is sent. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as R from "@/lib/route-planner";

const DAY = "2031-06-10";
const own = { userId: 1, role: "owner" };
const drvWho = { userId: 9, role: "delivery" };
const base = { ...(SETTING_DEFAULTS as unknown as Record<string, unknown>), routePlannerOn: true, stockAddress: "1 Stock Rd, Monroe" };
let driver = 0, driver2 = 0, truck = 0;
const ids: number[] = [];
beforeAll(async () => {
  [driver, driver2] = (await db.insert(schema.adminUsers).values([{ name: "Route Driver", phone: "+18455550991", role: "delivery", active: true }, { name: "Second Driver", phone: "+18455550992", role: "delivery", active: true }] as never).returning()).map((u) => u.id);
  [truck] = (await db.insert(schema.vehicles).values({ name: "Truck R", capacity: 2 }).returning()).map((v) => v.id);
  await db.insert(schema.geocodeCache).values([
    { address: "1 stock rd, monroe", lat: 41.33, lng: -74.18, source: "test" },
    { address: "far st, monroe", lat: 41.5, lng: -74.18, source: "test" },
    { address: "near st, monroe", lat: 41.34, lng: -74.18, source: "test" },
    { address: "mid st, monroe", lat: 41.4, lng: -74.18, source: "test" },
  ]);
  const [c] = await db.insert(schema.categories).values({ name: "Route Cat", active: true }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Route Castle", priceCents: 1, quantity: 9, active: true }).returning();
  await db.insert(schema.itemExtras).values({ productId: p.id, weightLbs: 400 });
  for (const [addr, extra] of [["Far St, Monroe", { eventDetails: { windowTo: "9:10 AM" } }], ["Near St, Monroe", {}], ["Mid St, Monroe", {}]] as const) {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: DAY, pickupDate: "2031-06-11", subtotalCents: 1, totalCents: 1, deliveryAddress: addr, deliveryDriverId: driver, deliveryVehicleId: truck, ...extra } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 1 } as never);
    ids.push(o.id);
  }
  await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: DAY, pickupDate: "2031-06-11", subtotalCents: 1, totalCents: 1, deliveryAddress: "Nowhere Lane" } as never);
});

describe("route planner", () => {
  it("Off by default; estimates are straight line x road factor at the average speed", () => {
    expect(R.routePlannerOn(SETTING_DEFAULTS as Record<string, unknown>)).toBe(false);
    const a = { lat: 41.33, lng: -74.18 }, b = { lat: 41.5, lng: -74.18 };
    expect(Math.round(R.miles(a, b) * 10) / 10).toBe(11.7);
    expect(R.driveMinutes(a, b, {})).toBe(Math.round(((R.miles(a, b) * 1.3) / 30) * 60));
    expect(R.namedLines("Truck R: 600\nbad").get("truck r")).toBe("600");
  });
  it("A546 / A547 one-click order by distance and by time; locked stops keep their place (A563)", async () => {
    const stops = (await R.dayStops(DAY, base)).filter((s) => s.driverId === driver);
    const start = await R.startPoint(base);
    expect(R.optimize(stops, start, "distance").map((s) => s.address)).toEqual(["Near St, Monroe", "Mid St, Monroe", "Far St, Monroe"]);
    expect(R.optimize(stops, start, "time")[0].address).toBe("Far St, Monroe");
    const locked = stops.map((s) => (s.address === "Far St, Monroe" ? { ...s, locked: true } : s));
    expect(R.optimize(locked, start, "distance")[0].address).toBe("Far St, Monroe");
  });
  it("A545 timeline, conflicts (late, load, weight, daily limit, no map point), stops with no driver, operations", async () => {
    const st = { ...base, vehicleWeightLimits: "Truck R: 1000", dailyDeliveryLimit: "3" };
    const p = await R.plan(DAY, st);
    const r = p.routes.get(driver)!;
    expect(r.rows.every((s) => s.arrive !== null)).toBe(true);
    expect(r.miles).toBeGreaterThan(0);
    const kinds = p.conflicts.map((c) => c.kind).sort();
    expect(kinds).toEqual(expect.arrayContaining(["late", "load", "weight", "daily_limit", "no_point"]));
    expect(p.unscheduled.map((s) => s.address)).toEqual(["Nowhere Lane"]);
    const ops = await R.operations(DAY, "2031-06-09", { ...st, routeCostPerMile: "1" });
    expect([ops.unscheduled, ops.costCents > 0]).toEqual([1, true]);
  });
  it("A557 custom stops, A559 minutes, A555 split note; drivers cannot change routes", async () => {
    await expect(R.addCustomStop(DAY, driver, "Gas", "", 15, drvWho)).rejects.toBeInstanceOf(R.RouteError);
    const id = await R.addCustomStop(DAY, driver, "Reload at Warehouse", "1 Stock Rd, Monroe", 30, own);
    await R.setMinutes(ids[1], "delivery", 45, own);
    await expect(R.setMinutes(ids[1], "delivery", 0, own)).rejects.toBeInstanceOf(R.RouteError);
    await R.recordSplit(ids[0], "delivery", "Slide on the second truck", own);
    const stops = await R.dayStops(DAY, base);
    expect(stops.find((s) => s.customId === id)?.minutes).toBe(30);
    expect(stops.find((s) => s.orderId === ids[1])?.minutes).toBe(45);
    expect((await R.splitsFor([ids[0]])).length).toBe(1);
    await R.removeCustomStop(id, own);
    expect((await R.dayStops(DAY, base)).some((s) => s.customId === id)).toBe(false);
    const log = (await db.select().from(schema.auditLog)).map((r) => r.action);
    for (const k of ["route.custom_stop", "route.stop_minutes", "route.stop_split", "route.custom_stop_removed"]) expect(log, k).toContain(k);
  });
  it("A567 / A568 take stops off (locked refused), move a route to a vehicle, save the one-click order", async () => {
    await R.setLock(ids[0], "delivery", true, own);
    await expect(R.unscheduleStop(ids[0], "delivery", own)).rejects.toThrow(/locked/);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "route.stop_lock"))).at(-1)?.after).toEqual({ stop: "delivery", locked: true });
    const [v2] = await db.insert(schema.vehicles).values({ name: "Van R" }).returning();
    expect(await R.routeToVehicle(DAY, driver, v2.id, base, own)).toBe(3);
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, ids[1]));
    expect(o.deliveryVehicleId).toBe(v2.id);
    expect(await R.unscheduleRoute(DAY, driver, base, own)).toBe(2); // the locked one stays
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, ids[0])))[0].deliveryDriverId).toBe(driver);
    await R.saveOrder(DAY, [`${ids[2]}-delivery`, `${ids[1]}-delivery`, "bad"], base, own);
    void driver2;
  });
  it("wired behind the switch", () => {
    expect(readFileSync("src/app/admin/(app)/route-planner/page.tsx", "utf8")).toContain("if (!R.routePlannerOn(st)) notFound()");
    expect(readFileSync("src/app/admin/(app)/route-planner/packet/page.tsx", "utf8")).toContain("if (!R.routePlannerOn(st)) notFound()");
    expect(readFileSync("src/app/admin/(app)/route-planner/actions.ts", "utf8")).toContain("lib.routePlannerOn(st)");
  });
});

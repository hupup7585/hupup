import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

/* New plan WF-8-2 / WF-8-6 (Dec 3, 2026), migration 0150: vehicles and helpers on stops, switch vehiclesOn (default Off).
 * Warnings, never blocks: a vehicle loaded past its items per day, a helper who is also the driver. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireStaff: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { addVehicle, assignCrew, crewWarnings, parseVehicle, updateVehicle, vehicleLoad } from "@/lib/vehicles";
import { assignDriversAction } from "@/app/admin/(app)/orders/[id]/driver-actions";
import { addVehicleAction } from "@/app/admin/(app)/delivery-settings/vehicle-actions";

let castle = 0;
let driver = 0;
let helper = 0;
const DAY = "2027-08-02";
async function order(qty: number, extra: Partial<typeof schema.orders.$inferInsert> = {}) {
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: DAY, pickupDate: "2027-08-03", subtotalCents: 1, ...extra }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: castle, qty, unitPriceCents: 1 });
  return o.id;
}
const run = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return "";
  } catch (e) {
    return decodeURIComponent(String((e as Error).message));
  }
};

beforeAll(async () => {
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping balloons" }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 1, quantity: 20 }).returning())[0].id;
  driver = (await db.insert(schema.adminUsers).values({ name: "Driver Vh", phone: "+18455550601", role: "delivery" }).returning())[0].id;
  helper = (await db.insert(schema.adminUsers).values({ name: "Helper Vh", phone: "+18455550602", role: "delivery" }).returning())[0].id;
});

describe("WF-8-2/8-6 the vehicle list", () => {
  it("checks the name and the items per day; names are unique; changes are logged", async () => {
    expect(parseVehicle("Big Van", "")).toEqual({ name: "Big Van", capacity: null });
    expect(() => parseVehicle("", "")).toThrow(/name/);
    expect(() => parseVehicle("Van", "0")).toThrow(/whole number/);
    expect(() => parseVehicle("Van", "2.5")).toThrow(/whole number/);
    const v = await addVehicle("Small Van", "6", null);
    await expect(addVehicle("small van", "", null)).rejects.toThrow(/already on the list/);
    await updateVehicle(v.id, "Small Van", "5", true, null);
    expect((await db.select().from(schema.vehicles).where(eq(schema.vehicles.id, v.id)))[0].capacity).toBe(5);
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "vehicle"));
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(["vehicle.added", "vehicle.changed"]));
    expect(await run(() => { const f = new FormData(); f.set("name", ""); return addVehicleAction(f); })).toMatch(/Not saved: Type the vehicle/);
  });
});

describe("WF-8-2/8-6 vehicle and helper on a stop", () => {
  it("Off by default", () => expect((SETTING_DEFAULTS as Record<string, unknown>).vehiclesOn).toBe(false));
  it("warns past the items per day and when the helper is the driver; a vehicle that is off is refused", async () => {
    const truck = await addVehicle("Truck Vh", "10", null);
    const a = await order(6, { deliveryDriverId: driver });
    const b = await order(5);
    await assignCrew(a, "delivery", truck.id, driver, null);
    expect(await crewWarnings(a, "delivery")).toEqual(["Delivery: the helper is also the driver."]);
    await assignCrew(b, "delivery", truck.id, helper, null);
    expect(await vehicleLoad(truck.id, DAY)).toEqual({ items: 11, stops: 2 });
    expect((await crewWarnings(b, "delivery"))[0]).toMatch(/Truck Vh has 11 items on 2027-08-02 \(2 stops\), more than the 10 it carries/);
    // a cancelled order is not counted
    await db.update(schema.orders).set({ status: "CANCELLED" }).where(eq(schema.orders.id, a));
    expect(await vehicleLoad(truck.id, DAY)).toEqual({ items: 5, stops: 1 });
    // audit: an expired payment hold is not counted; a hold still running is
    const held = await order(3, { status: "PENDING_PAYMENT", holdExpiresAt: new Date(Date.now() - 60_000), deliveryVehicleId: truck.id } as never);
    expect(await vehicleLoad(truck.id, DAY)).toEqual({ items: 5, stops: 1 });
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() + 3_600_000) }).where(eq(schema.orders.id, held));
    expect(await vehicleLoad(truck.id, DAY)).toEqual({ items: 8, stops: 2 });
    // a staff hold (On Hold) counts while it runs, not once it ended
    await db.update(schema.orders).set({ status: "ON_HOLD", holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.orders.id, held));
    expect(await vehicleLoad(truck.id, DAY)).toEqual({ items: 5, stops: 1 });
    await db.update(schema.orders).set({ holdExpiresAt: new Date(Date.now() + 3_600_000) }).where(eq(schema.orders.id, held));
    expect(await vehicleLoad(truck.id, DAY)).toEqual({ items: 8, stops: 2 });
    await db.update(schema.orders).set({ status: "CANCELLED" }).where(eq(schema.orders.id, held));
    await updateVehicle(truck.id, "Truck Vh", "10", false, null);
    const c = await order(1);
    await expect(assignCrew(c, "delivery", truck.id, null, null)).rejects.toThrow(/on the list and in use/);
    expect(await crewWarnings(b, "delivery")).toContain("Delivery: Truck Vh is turned off on the vehicle list.");
    await db.update(schema.adminUsers).set({ active: false }).where(eq(schema.adminUsers.id, helper));
    expect(await crewWarnings(b, "delivery")).toContain("Delivery: the helper (Helper Vh) is no longer active staff.");
    await db.update(schema.adminUsers).set({ active: true }).where(eq(schema.adminUsers.id, helper));
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "order.delivery_crew"));
    expect(log.length).toBeGreaterThanOrEqual(2);
  });
  it("the Drivers box saves them only while the switch is on", async () => {
    const van = await addVehicle("Van Vh", "", null);
    const id = await order(1);
    const form = () => {
      const f = new FormData();
      f.set("delivery", "");
      f.set("pickup", "");
      f.set("crew", "1");
      f.set("vehicle:delivery", String(van.id));
      f.set("helper:pickup", String(helper));
      return f;
    };
    await run(() => assignDriversAction(id, form()));
    expect((await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0].deliveryVehicleId).toBeNull(); // Off
    await saveSetting("vehiclesOn" as never, true as never);
    try {
      expect(await run(() => assignDriversAction(id, form()))).toMatch(/Drivers saved\./);
      const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, id));
      expect([o.deliveryVehicleId, o.pickupHelperId]).toEqual([van.id, helper]);
      const bad = form();
      bad.set("vehicle:delivery", "abc");
      expect(await run(() => assignDriversAction(id, bad))).toMatch(/Delivery vehicle or helper not saved: choose from the list/);
    } finally {
      await saveSetting("vehiclesOn" as never, false as never);
    }
  });
  it("the screens show the choices only while the switch is on", () => {
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("(await getSettings()).vehiclesOn === true");
    expect(readFileSync("src/app/admin/(app)/delivery-settings/page.tsx", "utf8")).toContain("settings.vehiclesOn === true");
  });
  it("a helper sees the stops they help on, read only, only while the switch is on", () => {
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).toContain(".vehiclesOn === true;");
    expect(page).toContain("isMyStop(o, stop, staff.userId) || helperOnly(o, stop)");
    // no stop buttons, signature or photos for a helper-only stop
    expect(page).toMatch(/helperOnly\(o, stop\) \? \([\s\S]{0,300}data-helper-stop[\s\S]{0,200}\) : \(\s*<>[\s\S]{0,200}<SignaturePad[\s\S]{0,300}<StopActions/);
    expect(page).toContain("!helperOnly(o, stop) && photos.some(");
  });
});

describe("audit: two vehicles with one name at once", () => {
  it("the second gets the usual message, not an error page", async () => {
    const { addVehicle } = await import("@/lib/vehicles");
    const r = await Promise.allSettled([addVehicle("Race Van Vh", "10", null), addVehicle("race van vh", "10", null)]);
    expect(r.filter((x) => x.status === "fulfilled").length).toBe(1);
    expect(String((r.find((x) => x.status === "rejected") as PromiseRejectedResult).reason.message)).toMatch(/already on the list/);
  });
});

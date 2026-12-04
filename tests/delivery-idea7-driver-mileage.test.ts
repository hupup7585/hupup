import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Delivery idea #7 (Abraham's ideas list, approved Dec 4, 2026, 11:05 AM ET): miles per day for the books. The Books
   mileage log already exists (Bookkeeping > Mileage); this adds the driver's own entry on the Delivery screen into
   that log. Off by default (driverMileageMode "off" = today). Options: miles or odometer, a vehicle list, how many
   days back. A locked month takes nothing; a reversed trip is not counted. In-memory database. */
const h = vi.hoisted(() => ({ st: {} as Record<string, unknown> }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/settings", async (orig) => {
  const real = await orig<typeof import("@/lib/settings")>();
  return { ...real, getSettings: async () => ({ ...real.SETTING_DEFAULTS, ...h.st }) };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import { configDef, validateConfig } from "@/lib/config-registry";
import { driverMileageRules, milesLogged, saveDriverMileage, tripTenths } from "@/lib/driver-mileage";

const NOW = new Date("2027-03-03T22:00:00Z"); // Wednesday 5 PM in New York
const yossi = { userId: 7, name: "Yossi" };
beforeEach(() => {
  h.st = {};
});

describe("Delivery idea #7: mileage from the Delivery screen", () => {
  it("off to start: nothing shows and nothing is saved (today)", async () => {
    expect(SETTING_DEFAULTS.driverMileageMode).toBe("off");
    expect(SETTING_DEFAULTS.driverMileageVehicles).toBe("");
    expect(SETTING_DEFAULTS.driverMileageDays).toBe("1");
    expect(await saveDriverMileage({ staff: yossi, miles: "10", now: NOW })).toMatchObject({ ok: false });
    expect(await db.select().from(schema.bookMileage)).toEqual([]);
  });

  it("the settings are checked in Admin", () => {
    expect(validateConfig(configDef("driverMileageMode")!, "odometer")).toMatchObject({ ok: true });
    expect(validateConfig(configDef("driverMileageMode")!, "gps")).toMatchObject({ ok: false });
    expect(validateConfig(configDef("driverMileageVehicles")!, "Truck 1\nVan")).toMatchObject({ ok: true });
    expect(validateConfig(configDef("driverMileageVehicles")!, "x".repeat(41))).toMatchObject({ ok: false });
    expect(driverMileageRules({ driverMileageMode: "miles", driverMileageVehicles: " Truck 1 \nTruck 1\n\nVan", driverMileageDays: "9" })).toEqual({ mode: "miles", vehicles: ["Truck 1", "Van"], days: 1 });
  });

  it("the miles: typed (one decimal) or worked out from the odometer; wrong readings are refused", () => {
    expect(tripTenths("miles", { miles: "42.5" })).toEqual({ tenths: 425, note: null });
    expect(tripTenths("miles", { miles: "0" })).toHaveProperty("error");
    expect(tripTenths("miles", { miles: "4.25" })).toHaveProperty("error");
    expect(tripTenths("miles", { miles: "2500" })).toHaveProperty("error");
    expect(tripTenths("odometer", { start: "10500.2", end: "10561.0" })).toEqual({ tenths: 608, note: "Odometer 10500.2 to 10561" });
    expect(tripTenths("odometer", { start: "100", end: "90" })).toEqual({ error: "The end reading must be more than the start reading." });
    expect(tripTenths("odometer", { start: "", end: "90" })).toHaveProperty("error");
    expect(tripTenths("odometer", { start: "0", end: "5000" })).toHaveProperty("error");
  });

  it("miles: saved in the Books mileage log under the driver's name, with a Books history line", async () => {
    h.st = { driverMileageMode: "miles" };
    expect(await saveDriverMileage({ staff: yossi, miles: "35.5", now: NOW })).toEqual({ ok: true, message: "Saved: 35.5 miles on 2027-03-03." });
    const [t] = await db.select().from(schema.bookMileage).where(eq(schema.bookMileage.driver, "Yossi"));
    expect(t).toMatchObject({ tripDate: "2027-03-03", driver: "Yossi", milesTenths: 355, purpose: "Delivery", vehicle: null, notes: "Delivery screen", createdBy: 7 });
    const hist = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, String(t.id)));
    expect(hist.map((x) => x.action)).toContain("books.mileage_added");
    expect(await milesLogged("Yossi", "2027-03-03")).toBe(35.5);
  });

  it("odometer, with a vehicle list: the vehicle must be one on the list", async () => {
    h.st = { driverMileageMode: "odometer", driverMileageVehicles: "Truck 1\nVan" };
    const moshe = { userId: 8, name: "Moshe" };
    expect(await saveDriverMileage({ staff: moshe, start: "100", end: "150", vehicle: "Bike", now: NOW })).toEqual({ ok: false, message: "Choose the vehicle." });
    expect(await saveDriverMileage({ staff: moshe, start: "100", end: "150", vehicle: "Van", now: NOW })).toMatchObject({ ok: true });
    const [t] = await db.select().from(schema.bookMileage).where(eq(schema.bookMileage.driver, "Moshe"));
    expect(t).toMatchObject({ vehicle: "Van", milesTenths: 500, notes: "Odometer 100 to 150 (Delivery screen)" });
  });

  it("days back: today and the days allowed only (0 = today only)", async () => {
    h.st = { driverMileageMode: "miles", driverMileageDays: "1" };
    const dovid = { userId: 9, name: "Dovid" };
    expect((await saveDriverMileage({ staff: dovid, miles: "5", tripDate: "2027-03-02", now: NOW })).ok).toBe(true);
    expect(await saveDriverMileage({ staff: dovid, miles: "5", tripDate: "2027-03-01", now: NOW })).toEqual({ ok: false, message: "Date the trip today or up to 1 day back." });
    expect((await saveDriverMileage({ staff: dovid, miles: "5", tripDate: "2027-03-04", now: NOW })).ok).toBe(false); // a future day
    h.st = { driverMileageMode: "miles", driverMileageDays: "0" };
    expect(await saveDriverMileage({ staff: dovid, miles: "5", tripDate: "2027-03-02", now: NOW })).toEqual({ ok: false, message: "Trips are dated today." });
  });

  it("a locked month takes nothing new; a trip reversed in Books is not counted for the day", async () => {
    h.st = { driverMileageMode: "miles" };
    await db.insert(schema.bookLocks).values({ month: "2027-02" } as typeof schema.bookLocks.$inferInsert);
    expect(await saveDriverMileage({ staff: yossi, miles: "5", tripDate: "2027-02-28", now: new Date("2027-03-01T15:00:00Z") })).toEqual({ ok: false, message: "2027-02 is locked in Books. Ask the Owner." });
    const shmuel = { userId: 10, name: "Shmuel" };
    await saveDriverMileage({ staff: shmuel, miles: "20", now: NOW });
    await saveDriverMileage({ staff: shmuel, miles: "7", now: NOW });
    const [first] = await db.select().from(schema.bookMileage).where(eq(schema.bookMileage.milesTenths, 200));
    await db.insert(schema.bookMileage).values({ tripDate: "2027-03-05", driver: "Shmuel", milesTenths: -200, purpose: "Delivery", correctsId: first.id });
    expect(await milesLogged("Shmuel", "2027-03-03")).toBe(7);
  });

  it("the Delivery screen shows the entry only while on; drivers, Owner and Secretary may use it", () => {
    const page = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(page).toContain('if (r.mode === "off") return null;');
    expect(page).toContain("{mileage && <MileageEntry {...mileage} />}");
    const actions = readFileSync("src/app/admin/deliveries/actions.ts", "utf8");
    const fn = actions.slice(actions.indexOf("export async function driverMileageAction"));
    expect(fn).toContain('await requireStaff(["owner", "secretary", "delivery"])');
    expect(fn).toContain("staff: { userId: staff.userId ?? null, name: staff.name ?? null }"); // their own name, never from the form
  });
});

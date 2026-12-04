import { beforeAll, describe, expect, it, vi } from "vitest";

/* Admin idea #4 (Dec 4, 2026): cleaning checklist per item. Switches cleanOnReturnOn, careChecklistRequired and
   driverCleanMarkOn, and the text setting careChecklists, all Off / empty by default (today's behavior). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ ok: true }) }));

import { readFileSync } from "node:fs";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { configDef } from "@/lib/config-registry";
import { CONFIG_EXPLANATIONS } from "@/lib/config-explanations";
import { assignUnits } from "@/lib/units";
import { awaitingCleaning, awaitingInspection, recordCare } from "@/lib/unit-care";
import { careChecklistsRule, checklistFor, parseCareChecklists } from "@/lib/care-checklist-parse";

const D = SETTING_DEFAULTS as Record<string, unknown>;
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
const booking = async (day: string) => {
  const id = await order("CONFIRMED", day);
  await db.insert(schema.orderItems).values({ orderId: id, productId: castle, qty: 1, unitPriceCents: 10000 });
  return id;
};

beforeAll(async () => {
  customerId = (await db.insert(schema.customers).values({ name: "Clean", phone: "+18455550998" }).returning())[0].id;
  const [c] = await db.insert(schema.categories).values({ name: "Jumping Balloons", spokenName: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning();
  castle = (await db.insert(schema.products).values({ categoryId: c.id, name: "Castle", priceCents: 10000, quantity: 1, active: true, sortOrder: 1 }).returning())[0].id;
  unitId = (await db.insert(schema.equipmentUnits).values({ productId: castle, code: "CASTLE-01" }).returning())[0].id;
});

describe("Admin idea #4: the settings", () => {
  it("each starts Off or empty, is in All Settings and has an explanation", () => {
    for (const k of ["cleanOnReturnOn", "careChecklistRequired", "driverCleanMarkOn"]) expect(D[k], k).toBe(false);
    expect(D.careChecklists).toBe("");
    for (const k of ["cleanOnReturnOn", "careChecklists", "careChecklistRequired", "driverCleanMarkOn"]) {
      expect(configDef(k)?.mode, k).toBe("edit");
      expect(CONFIG_EXPLANATIONS[k as keyof typeof CONFIG_EXPLANATIONS], k).toBeTruthy();
    }
  });
  it("cleaning steps: one line per item, repeated steps once, bad lines refused", () => {
    const m = parseCareChecklists("12: Sweep, Wipe the walls, Sweep\n\n7: Check the blower\nnot a line");
    expect(m.get(12)).toEqual(["Sweep", "Wipe the walls"]);
    expect(m.get(7)).toEqual(["Check the blower"]);
    expect(m.size).toBe(2);
    expect(careChecklistsRule("12: Sweep\n7: Wipe")).toBeNull();
    expect(careChecklistsRule("Sweep, Wipe")).toMatch(/item ID/);
    expect(checklistFor({}, 12)).toEqual([]);
  });
});

describe("Admin idea #4: wait for Cleaned after pickup (cleanOnReturnOn)", () => {
  it("Off: a picked-up unit is given to the next booking, as today", async () => {
    await pickedUp("2026-11-20");
    expect((await awaitingCleaning()).size).toBe(0);
    expect((await assignUnits(await booking("2027-07-06"), { quiet: true })).assigned).toBe(1);
  });
  it("On: earlier pickups count as cleaned; a new pickup waits until Cleaned is saved", async () => {
    await saveSetting("cleanOnReturnOn" as never, true as never);
    expect((await awaitingCleaning()).size).toBe(0);
    await pickedUp("2026-11-27");
    expect([...(await awaitingCleaning()).keys()]).toEqual([unitId]);
    expect((await awaitingInspection()).size).toBe(0); // the inspection switch stays Off and separate
    const next = await booking("2027-07-13");
    expect((await assignUnits(next, { quiet: true })).assigned).toBe(0);
    await recordCare(unitId, "cleaned", "", 42);
    expect((await awaitingCleaning()).size).toBe(0);
    expect((await assignUnits(next, { quiet: true })).assigned).toBe(1);
    await saveSetting("cleanOnReturnOn" as never, false as never);
  });
});

describe("Admin idea #4: cleaning steps when Cleaned is saved", () => {
  it("steps optional by default; ticked steps are kept with who and when", async () => {
    await saveSetting("careChecklists" as never, `${castle}: Sweep, Wipe the walls` as never);
    await recordCare(unitId, "cleaned", "", 7, undefined, ["Sweep", "Not a step"]);
    const rows = await db.select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "unit.care_cleaned"), eq(schema.auditLog.userId, 7)));
    expect((rows[0].after as { steps: string[] }).steps).toEqual(["Sweep"]);
  });
  it("careChecklistRequired On: refused until every step is ticked, naming the missing ones", async () => {
    await saveSetting("careChecklistRequired" as never, true as never);
    await expect(recordCare(unitId, "cleaned", "", 7, undefined, ["Sweep"])).rejects.toThrow(/Wipe the walls/);
    await expect(recordCare(unitId, "cleaned", "", 7, undefined, ["Sweep", "Wipe the walls"])).resolves.toBeUndefined();
    // other kinds are not affected
    await expect(recordCare(unitId, "inspected", "", 7)).resolves.toBeUndefined();
    await saveSetting("careChecklistRequired" as never, false as never);
    await saveSetting("careChecklists" as never, "" as never);
  });
});

describe("Admin idea #4: driver Mark Cleaned (driverCleanMarkOn)", () => {
  it("the action refuses while Off, checks the stop and the unit, and saves through recordCare", () => {
    const a = readFileSync("src/app/admin/deliveries/actions.ts", "utf8");
    const fn = a.slice(a.indexOf("export async function driverCleanAction"));
    expect(fn).toMatch(/if \(st\.driverCleanMarkOn !== true\) return \{ ok: false/);
    expect(fn).toContain('isMyStop(full.order, "pickup", staff.userId)');
    expect(fn).toContain("That unit is not on this order.");
    expect(fn).toContain('recordCare(unitId, "cleaned"');
  });
  it("the Deliveries page shows the button only while the switch is on", () => {
    const p = readFileSync("src/app/admin/deliveries/page.tsx", "utf8");
    expect(p).toContain("if (stc.driverCleanMarkOn === true)");
    expect(p).toContain('stop === "pickup" && cleanMarks.has(o.id) && <CleanMark');
  });
});

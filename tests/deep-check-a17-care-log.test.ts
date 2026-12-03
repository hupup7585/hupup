import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Deep check A-17 (Abraham, Dec 2, 2026, 8:40 PM ET): equipment care log. Off by default; counters and due flags; the
   booking block only when both switches are on. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting, SETTING_DEFAULTS } from "@/lib/settings";
import { careRules, careStates, loadCareRules, overdueUnitIds, recordCare } from "@/lib/unit-care";
import { assignUnits } from "@/lib/units";
import { addDays, todayISO } from "@/lib/dates";

let pid = 0, u1 = 0, u2 = 0;
const today = todayISO();
const units = async () => db.select({ id: schema.equipmentUnits.id, createdAt: schema.equipmentUnits.createdAt }).from(schema.equipmentUnits);
const order = async (day: string) => {
  const id = (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: day, pickupDate: addDays(day, 1), totalCents: 1, paidCents: 1 }).returning())[0].id;
  await db.insert(schema.orderItems).values({ orderId: id, productId: pid, qty: 1, unitPriceCents: 100 });
  return id;
};
beforeAll(async () => {
  const c = (await db.insert(schema.categories).values({ name: "Jumping Balloons", ivrDigit: 1, sortOrder: 1, active: true }).returning())[0].id;
  pid = (await db.insert(schema.products).values({ categoryId: c, name: "Castle Bouncer", priceCents: 12000, quantity: 2, active: true }).returning())[0].id;
  const old = new Date(Date.now() - 40 * 86400000);
  u1 = (await db.insert(schema.equipmentUnits).values({ productId: pid, code: "CASTLE-01", createdAt: old }).returning())[0].id;
  u2 = (await db.insert(schema.equipmentUnits).values({ productId: pid, code: "CASTLE-02", createdAt: old }).returning())[0].id;
  // three past rentals on unit 1
  for (const d of [-10, -6, -3]) {
    const o = (await db.insert(schema.orders).values({ status: "PICKED_UP", channel: "POS", eventDate: addDays(today, d), pickupDate: addDays(today, d + 1), totalCents: 1, paidCents: 1 }).returning())[0].id;
    await db.insert(schema.unitBookings).values({ unitId: u1, day: addDays(today, d), orderId: o });
  }
});

describe("A-17: equipment care log", () => {
  it("default Off: no rules, nothing due, nothing blocked", async () => {
    const D = SETTING_DEFAULTS as Record<string, unknown>;
    expect([D.careRemindersOn, D.careInspectEveryRentals, D.careInspectEveryDays, D.careBlockOverdue]).toEqual([false, "0", "0", false]);
    const rules = careRules(D);
    expect(rules).toEqual({ on: false, everyRentals: 0, everyDays: 0, block: false });
    const st = await careStates(await units(), rules);
    expect(st.get(u1)?.rentalsSince).toBe(3);
    expect(st.get(u1)?.due).toBe(false);
    expect((await overdueUnitIds(careRules({ ...D, careBlockOverdue: true }))).size).toBe(0); // block needs reminders on
  });
  it("counters and due flags: N rentals and every N days; an inspection resets them", async () => {
    const rules = careRules({ careRemindersOn: true, careInspectEveryRentals: "3", careInspectEveryDays: "30" });
    let st = await careStates(await units(), rules);
    expect(st.get(u1)?.due).toBe(true);
    expect(st.get(u1)?.dueWhy.join(" ")).toMatch(/3 rentals since/);
    expect(st.get(u2)?.dueWhy.join(" ")).toMatch(/inspection was due/); // added 40 days ago, never inspected
    await recordCare(u1, "inspected", "", null);
    await recordCare(u1, "cleaned", "", null);
    await recordCare(u2, "inspected", "", null, addDays(today, -5));
    st = await careStates(await units(), rules);
    expect(st.get(u1)).toMatchObject({ due: false, rentalsSince: 0, lastInspected: today, lastCleaned: today, nextDue: addDays(today, 30) });
    expect(st.get(u2)?.due).toBe(false);
    await expect(recordCare(u1, "repair", "  ", null)).rejects.toThrow(/what was repaired/);
    await recordCare(u1, "repair", "New blower", null);
    expect((await careStates(await units(), rules)).get(u1)?.repairs).toEqual([{ day: today, note: "New blower" }]);
  });
  it("block only when On: an overdue unit is skipped when units are assigned", async () => {
    await recordCare(u2, "inspected", "", null, addDays(today, -60)); // older than the -5 entry: the last stays -5
    await saveSetting("careRemindersOn", true as never, null);
    await saveSetting("careInspectEveryDays", "3" as never, null); // u1 inspected today, u2 five days ago: u2 overdue
    let o = await order(addDays(today, 2));
    await assignUnits(o, { quiet: true });
    expect((await db.select().from(schema.unitBookings).where(eq(schema.unitBookings.orderId, o)))[0].unitId).toBe(u1); // u1 is first anyway
    // switch the block on: a second order the same day would need u2, which is overdue, so it gets none
    await saveSetting("careBlockOverdue", true as never, null);
    expect((await loadCareRules()).block).toBe(true);
    o = await order(addDays(today, 2));
    const r = await assignUnits(o, { quiet: true });
    expect(r.assigned).toBe(0);
    await saveSetting("careBlockOverdue", false as never, null);
    expect((await assignUnits(o, { quiet: true })).assigned).toBeGreaterThan(0);
  });
  it("pages: Units shows the care column and form only when on; Deliveries shows Inspection Due", () => {
    const page = readFileSync("src/app/admin/(app)/units/page.tsx", "utf8");
    expect(page).toContain("{rules.on && <th className=\"th\">Care</th>}");
    expect(page).toContain("data-unit-care-log");
    expect(readFileSync("src/app/admin/deliveries/page.tsx", "utf8")).toContain("data-stop-inspection-due");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* Abraham's list (Dec 3, 2026, 2:52 PM ET), Admin calendar and reports: A367 A369 A370 A371 A372 A378 A380 ED-28.
   Every switch Off by default; read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as C from "@/lib/calendar-reports";
import { DASHBOARD_CARDS, OPT_IN_CARDS } from "@/lib/dashboard-cards";

const D = SETTING_DEFAULTS as Record<string, unknown>;
let n = 0;
const mk = async (eventDate: string, pickupDate: string, status = "CONFIRMED", extra: Record<string, unknown> = {}) =>
  (await db.insert(schema.orders).values({ status, channel: "PHONE", eventDate, pickupDate, subtotalCents: 10000 + n++, totalCents: 12000, ...extra } as never).returning())[0];

describe("calendar and reports extras", () => {
  it("all Off by default; hover as today", () => {
    expect([C.calendarRevenueOn(D), C.calendarJobsOn(D), C.calendarConflictsOn(D), C.parkEventsOn(D), C.dashboardRolePresetsOn(D), C.chartShareOn(D), C.deliveryReportOn(D)]).toEqual([false, false, false, false, false, false, false]);
    expect(C.hoverParts(D)).toEqual([]);
    expect(C.presetFor(D, "secretary", Object.keys(DASHBOARD_CARDS), Object.keys(OPT_IN_CARDS))).toBeNull();
  });
  it("A369 sales and A370 jobs per day count booked orders only", async () => {
    const a = await mk("2031-03-02", "2031-03-03");
    await mk("2031-03-02", "2031-03-05");
    await mk("2031-03-02", "2031-03-03", "CANCELLED");
    const rev = await C.dailyRevenue("2031-03-01", "2031-03-07");
    expect(rev.get("2031-03-02")).toBe(a.subtotalCents * 2 + 1);
    const j = await C.jobsByDay("2031-03-01", "2031-03-07");
    expect(j.get("2031-03-02")).toEqual({ deliveries: 2, returns: 0, single: 1, multi: 1 });
    expect(j.get("2031-03-03")?.returns).toBe(1);
    expect(j.get("2031-03-05")?.returns).toBe(1);
  });
  it("A371 hover parts in the Owner's order; A372 over by", () => {
    const st = { calendarHoverParts: "free\nbogus\ndelivering" };
    expect(C.hoverParts(st)).toEqual(["free", "delivering"]);
    expect(C.hoverText("Castle", "Sunday", ["free", "delivering"], { event: 2, pickup: 0, between: 1, free: 0, bookable: 0 })).toBe("Castle on Sunday: 0 free, 2 delivering.");
    expect(C.overBy(2, { event: 2, between: 1 })).toBe(1);
    expect(C.overBy(3, { event: 2, between: 1 })).toBe(0);
  });
  it("A367 park names and A378 role presets", () => {
    const st = { parkEventsOn: true, parkPlaces: "Smith Clove Park\nCrane Park", dashboardRolePresetsOn: true, dashboardRolePresets: "secretary: tasks, inbox, officeQueue\nbad line" };
    expect(C.parkOf("1 Main St, smith clove park, Monroe", st)).toBe("Smith Clove Park");
    expect(C.parkOf("5 Elm St", st)).toBeNull();
    const p = C.presetFor(st, "secretary", Object.keys(DASHBOARD_CARDS), Object.keys(OPT_IN_CARDS))!;
    expect(p.off.split("\n")).not.toContain("tasks");
    expect(p.off.split("\n")).toContain("charts");
    expect(p.optIn).toBe("officeQueue");
    expect(C.presetFor(st, "delivery", Object.keys(DASHBOARD_CARDS), Object.keys(OPT_IN_CARDS))).toBeNull();
  });
  it("ED-28 delivery report: on time, late, not done, per person, problems", async () => {
    const [u] = await db.insert(schema.adminUsers).values({ name: "Driver Report", phone: "+18455550881", role: "delivery", active: true } as never).returning();
    const on = await mk("2030-05-06", "2030-05-07", "PICKED_UP", { deliveryDriverId: u.id });
    const late = await mk("2030-05-06", "2030-05-08", "DELIVERED");
    await mk("2030-05-06", "2030-05-09", "CONFIRMED");
    await db.insert(schema.deliveryEvents).values([
      { orderId: on.id, stop: "delivery", stage: "delivered", userId: u.id, at: new Date("2030-05-06T15:00:00Z") },
      { orderId: on.id, stop: "pickup", stage: "picked_up", userId: u.id, at: new Date("2030-05-07T15:00:00Z") },
      { orderId: late.id, stop: "delivery", stage: "delivered", userId: u.id, at: new Date("2030-05-07T15:00:00Z") },
      { orderId: late.id, stop: "delivery", stage: "problem", note: "Gate locked", userId: u.id, at: new Date("2030-05-06T15:00:00Z") },
    ]);
    const r = await C.deliveryReport("2030-05-01", "2030-05-10");
    expect(r.deliveries).toEqual({ done: 2, onTime: 1, late: 1, notDone: 0 }); // the third is still to come
    await mk("2020-05-06", "2020-05-07", "CONFIRMED");
    expect((await C.deliveryReport("2020-05-01", "2020-05-10")).deliveries.notDone).toBe(1); // a day that passed with no done step
    expect(r.pickups.done).toBe(1);
    expect(r.perPerson[0]).toMatchObject({ name: "Driver Report", deliveries: 2, pickups: 1 });
    expect(r.perDriverAssigned).toEqual([{ userId: u.id, name: "Driver Report", stops: 1 }]);
    expect(r.problems.map((p) => p.note)).toEqual(["Gate locked"]);
    expect(C.pct(1, 2)).toBe("50%");
  });
  it("wired behind the switches", () => {
    const cal = readFileSync("src/app/admin/(app)/calendar/page.tsx", "utf8");
    for (const s of ["CR.calendarRevenueOn(schedSt) && moneyOk", "CR.calendarJobsOn(schedSt)", "CR.hoverParts(schedSt)", "CR.calendarConflictsOn(schedSt)", "CR.parkEventsOn(schedSt)"]) expect(cal).toContain(s);
    expect(readFileSync("src/app/admin/(app)/page.tsx", "utf8")).toContain("chartShareOn(");
    expect(readFileSync("src/app/admin/(app)/reports/page.tsx", "utf8")).toContain("CR.deliveryReportOn(st)");
    expect(readFileSync("src/app/api/admin/chart-data/route.ts", "utf8")).toContain("chartShareOn(");
  });
});

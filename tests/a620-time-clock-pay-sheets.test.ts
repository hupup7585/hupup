import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* New plan A620 A624 A625 A626 (Dec 3, 2026): the time clock (in, out, breaks; hours per week) and the Owner's record
   only pay sheet (stops, miles, tips at the Owner's rates). Each Off by default. Nobody is paid; no money moves. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { SETTING_DEFAULTS } from "@/lib/settings";
import * as W from "@/lib/worker-time-pay";

const owner = { userId: 1, role: "owner" };
async function staff(name: string, role = "delivery") {
  const [u] = await db.insert(schema.adminUsers).values({ name, role, phone: `+1845556${String(Math.floor(Math.random() * 9000) + 1000)}`, active: true } as never).returning();
  return u.id as number;
}

describe("A620 A624 A625 A626 time clock and pay sheets", () => {
  it("every switch is Off by default", () => {
    const d = SETTING_DEFAULTS as unknown as Record<string, unknown>;
    for (const k of ["timeClockOn", "driverPayOn", "mileagePayOn", "workerTipsOn"]) expect(d[k], k).toBe(false);
    expect(W.anyPaySheetOn(d) || W.timeClockOn(d)).toBe(false);
  });

  it("weeks start on Sunday", () => {
    expect(W.weekStartOf("2026-12-03")).toBe("2026-11-29");
    expect(W.weekStartOf("2026-11-29")).toBe("2026-11-29");
    expect(W.weekStartOf("2026-12-05")).toBe("2026-11-29");
  });

  it("A620 clock in, break, clock out; wrong order refused; hours per week with breaks taken off", async () => {
    const id = await staff("Clock Carl");
    const who = { userId: id, role: "delivery" };
    const t = (hm: string) => new Date(`2026-12-01T${hm}:00-05:00`);
    await expect(W.clock("out", who, t("08:00"))).rejects.toThrow(/Clock in first/);
    await W.clock("in", who, t("08:00"));
    await expect(W.clock("in", who, t("08:05"))).rejects.toThrow(/already clocked in/);
    expect(await W.clockState(id)).toBe("working");
    await W.clock("break_start", who, t("12:00"));
    expect(await W.clockState(id)).toBe("break");
    await expect(W.clock("break_start", who, t("12:10"))).rejects.toThrow(/already on a break/);
    await W.clock("break_end", who, t("12:30"));
    await W.clock("out", who, t("16:30"));
    expect(await W.clockState(id)).toBe("out");
    await W.clock("in", who, t("17:00"));
    await W.clock("out", who, t("18:00")); // a second shift the same day
    const week = await W.weeklyHours("2026-11-29", t("20:00"));
    expect(week.find((r) => r.userId === id)).toMatchObject({ minutes: 8 * 60 + 60, shifts: 2 });
    expect((await W.weeklyHours("2026-12-06", t("20:00"))).some((r) => r.userId === id)).toBe(false);
    expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "worker.clock"))).length).toBe(6);
    await expect(W.clock("in", { userId: null, role: "owner" })).rejects.toThrow(/own account/);
  });

  it("A624 A625 A626 the pay sheet: stops counted once, miles by driver name, tips by hand, at the Owner's rates", async () => {
    const dan = await staff("Driver Dan");
    const eve = await staff("Driver Eve");
    await expect(W.setPayRates(1500, 65, { userId: 2, role: "secretary" })).rejects.toThrow(/Only the Owner/);
    await W.setPayRates(1500, 65, owner);
    await W.setPayRates(2000, 70, owner);
    expect(await W.payRates()).toEqual({ perStopCents: 2000, perMileCents: 70 });
    const at = new Date("2026-12-02T15:00:00Z");
    await db.insert(schema.deliveryEvents).values([
      { orderId: 501, stop: "delivery", stage: "delivered", userId: dan, at },
      { orderId: 501, stop: "delivery", stage: "delivered", userId: dan, at }, // pressed twice: one stop
      { orderId: 501, stop: "pickup", stage: "picked_up", userId: dan, at },
      { orderId: 502, stop: "delivery", stage: "out_for_delivery", userId: dan, at }, // not finished
      { orderId: 503, stop: "delivery", stage: "delivered", userId: eve, at: new Date("2026-12-07T15:00:00Z") }, // next week
    ] as never);
    await db.insert(schema.bookMileage).values([
      { tripDate: "2026-12-01", driver: "driver  dan", milesTenths: 123 },
      { tripDate: "2026-12-10", driver: "Driver Dan", milesTenths: 500 },
    ] as never);
    await expect(W.addTip(eve, 0, "2026-12-02", "", owner)).rejects.toThrow(/amount/);
    await W.addTip(eve, W.dollarsToCents("20.50"), "2026-12-02", "Birthday party", owner);
    expect(() => W.dollarsToCents("abc")).toThrow();
    const sheet = await W.paySheet("2026-11-29");
    expect(sheet.rows.find((r) => r.userId === dan)).toMatchObject({ stops: 2, stopPayCents: 4000, milesTenths: 123, milePayCents: 861, tipCents: 0 });
    expect(sheet.rows.find((r) => r.userId === eve)).toMatchObject({ stops: 0, tipCents: 2050 });
    for (const a of ["worker.pay_rates", "worker.tip"]) expect((await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, a))).length).toBeGreaterThan(0);
  });

  it("pages and actions check login and switches; the pay sheet never touches money tables", () => {
    const tc = readFileSync("src/app/admin/(app)/time-clock/page.tsx", "utf8");
    const tca = readFileSync("src/app/admin/(app)/time-clock/actions.ts", "utf8");
    const ps = readFileSync("src/app/admin/(app)/pay-sheets/page.tsx", "utf8");
    const psa = readFileSync("src/app/admin/(app)/pay-sheets/actions.ts", "utf8");
    expect(tc).toContain('requireStaff(["owner", "secretary"])');
    expect(tc).toContain("notFound()");
    expect(tca).toContain("L.timeClockOn(");
    expect(ps).toContain('requireOwner("/admin/pay-sheets")');
    expect(ps).toContain("notFound()");
    expect(psa).toContain('requireOwner("/admin/pay-sheets")');
    expect(psa).toContain("l.workerTipsOn(st)");
    const lib = readFileSync("src/lib/worker-time-pay.ts", "utf8");
    expect(lib).not.toMatch(/insert\(schema\.(bookEntries|payments|bookLedger)/);
  });
});

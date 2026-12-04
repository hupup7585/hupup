import { describe, expect, it, vi } from "vitest";

/* Books register proof pass (Dec 3, 2026): CR-B122 sync safeguards; A620 time clock; A622 commissions; A623 contractor
   split; A633 staff cost per item. Each Off to start; nothing is sent, paid or deleted; reports are for the Owner only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import * as S from "@/lib/books-accounting-sync";
import * as P from "@/lib/books-staff-pay";
import { BOOKS_OPTIONS } from "@/lib/books-options";

const booksOptionProblem = (k: string, v: string) => BOOKS_OPTIONS.find((o) => o.key === k)!.text!.check(v);

const set = (k: string, v: string) => saveSetting(k as never, v as never);
const owner = { role: "owner", userId: null };

describe("CR-B122: sync log, duplicate-safe keys, exception list", () => {
  it("off: no plan; on: new, then skipped once recorded, changed, and reconciled changes go to the exception list", async () => {
    const [a, b] = await db.insert(schema.bookEntries).values([
      { entryDate: "2026-11-03", kind: "income", party: "Cohen", amountCents: 10800, taxCents: 800, method: "card" },
      { entryDate: "2026-11-04", kind: "expense", category: "Fuel", party: "Shell", amountCents: 5000, method: "card" },
    ] as never).returning();
    expect(await S.syncPlan("2026-11-01", "2026-11-30")).toBeNull();
    await set("booksAccountingSync", "qbo");
    let plan = (await S.syncPlan("2026-11-01", "2026-11-30"))!;
    expect(plan.map((p) => p.action)).toEqual(["new", "new"]);
    expect(plan[0].key).toMatch(new RegExp(`^B${a.id}:[0-9a-f]+$`));
    await expect(S.recordSyncSent("2026-11-01", "2026-11-30", { role: "manager", userId: null })).rejects.toThrow(/Owner/);
    expect(await S.recordSyncSent("2026-11-01", "2026-11-30", owner)).toBe(2);
    plan = (await S.syncPlan("2026-11-01", "2026-11-30"))!;
    expect(plan.map((p) => p.action)).toEqual(["unchanged", "unchanged"]);
    await expect(S.recordSyncSent("2026-11-01", "2026-11-30", owner)).rejects.toThrow(/Nothing new/);
    // the account names change, so what would be sent changes for both; the second is matched to the bank, so it is never overwritten
    await set("booksQuickbooksAccounts", "Bank account: Main Checking");
    await db.insert(schema.bookBankLines).values({ lineDate: "2026-11-04", description: "SHELL", amountCents: -5000, status: "matched", matchedEntryIds: [b.id] } as never);
    plan = (await S.syncPlan("2026-11-01", "2026-11-30"))!;
    expect(plan.find((p) => p.id === a.id)!.action).toBe("update");
    expect(plan.find((p) => p.id === b.id)!.action).toBe("exception");
    expect(await S.recordSyncSent("2026-11-01", "2026-11-30", owner)).toBe(1);
    expect((await db.select().from(schema.auditLog)).filter((l) => l.action === "books.sync_recorded")).toHaveLength(2);
  });
});

describe("A620: time clock (never payroll)", () => {
  it("off: refused; on: in, break, out; worked minutes less the break; Owner fixes with a reason, logged", async () => {
    const [u] = await db.insert(schema.adminUsers).values({ name: "Moshe", phone: "+18455550411", role: "delivery" }).returning();
    await expect(P.clock(u.id, "in", null)).rejects.toThrow(/off/);
    await set("booksTimeClock", "on");
    const t = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 3, h, m));
    await P.clock(u.id, "in", null, t(14));
    await expect(P.clock(u.id, "in", null, t(14, 5))).rejects.toThrow(/already clocked in/);
    await P.clock(u.id, "breakStart", null, t(16));
    await P.clock(u.id, "breakEnd", null, t(16, 30));
    await P.clock(u.id, "out", null, t(20));
    const [sh] = await P.shifts("2026-12-03", "2026-12-03");
    expect(sh.minutes).toBe(330);
    expect(sh.open).toBe(false);
    await expect(P.fixShift(sh.id, { clockIn: t(13).toISOString(), clockOut: t(20).toISOString(), reason: "Forgot" }, { role: "manager", userId: null })).rejects.toThrow(/Owner/);
    await expect(P.fixShift(sh.id, { clockIn: t(13).toISOString(), clockOut: t(20).toISOString(), reason: " " }, owner)).rejects.toThrow(/why/);
    await P.fixShift(sh.id, { clockIn: t(13).toISOString(), clockOut: t(20).toISOString(), reason: "Forgot to clock in" }, owner);
    expect((await P.shifts("2026-12-03", "2026-12-03"))[0].minutes).toBe(390);
    const log = (await db.select().from(schema.auditLog)).map((l) => l.action);
    for (const a of ["books.clock_in", "books.clock_break_start", "books.clock_break_end", "books.clock_out", "books.shift_fixed"]) expect(log).toContain(a);
    expect(P.nyLocalToIso("2026-12-03T09:00")).toBe("2026-12-03T14:00:00.000Z");
  });
});

describe("A622, A623, A633: staff money reports (Owner only, reports only)", () => {
  it("off: null; on: commissions, contractor split and staff cost per item", async () => {
    const [u] = await db.select().from(schema.adminUsers).where(eq(schema.adminUsers.name, "Moshe"));
    const [c] = await db.insert(schema.categories).values({ name: "Proof Cat", slug: "proof-cat" } as never).returning();
    const [prod] = await db.insert(schema.products).values({ name: "Castle", slug: "proof-castle", categoryId: c.id, priceCents: 20000 } as never).returning();
    const [o] = await db.insert(schema.orders).values({ customerName: "Cohen", customerPhone: "+18455550412", eventDate: "2026-12-03", pickupDate: "2026-12-03", channel: "phone", status: "CONFIRMED", subtotalCents: 20000, totalCents: 21600, createdByStaffId: u.id } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: prod.id, qty: 1, unitPriceCents: 20000 } as never);
    expect(await P.commissionsReport("2026-12-01", "2026-12-31", true)).toBeNull();
    expect(await P.contractorSplitReport("2026-12-01", "2026-12-31", true)).toBeNull();
    expect(await P.staffCostPerItem("2026-12-01", "2026-12-31", true)).toBeNull();
    expect(booksOptionProblem("booksCommissions", "Moshe five")).toBeTruthy();
    expect(booksOptionProblem("booksContractorSplit", "Castle: 30%")).toBeTruthy();
    await set("booksCommissions", "Moshe: 5%");
    await set("booksContractorSplit", "Castle: Yossi: 30%");
    await set("booksStaffItemCost", "on");
    await db.insert(schema.staffRates).values({ userId: u.id, hourlyCents: 2000 } as never);
    expect(await P.commissionsReport("2026-12-01", "2026-12-31", false)).toBeNull();
    expect(await P.commissionsReport("2026-12-01", "2026-12-31", true)).toEqual([{ person: "Moshe", percent: 5, bookings: 1, salesCents: 20000, commissionCents: 1000 }]);
    expect((await P.contractorSplitReport("2026-12-01", "2026-12-31", true))![0]).toMatchObject({ item: "Castle", person: "Yossi", rentals: 1, shareCents: 6000 });
    const k = (await P.staffCostPerItem("2026-12-01", "2026-12-31", true))!;
    expect(k.totalCents).toBe(13000);
    expect(k.rows).toEqual([{ item: "Castle", costCents: 13000 }]);
  });
});

import { readFileSync } from "node:fs";

describe("A620: staff clock themselves (Books Options, Off to start)", () => {
  it("off: only Books staff; on (with the time clock on): My Time Clock shows the person's own shift", async () => {
    await set("booksTimeClockSelf", "");
    expect(await P.selfClockOn()).toBe(false);
    await set("booksTimeClockSelf", "on");
    expect(await P.selfClockOn()).toBe(true);
    await set("booksTimeClock", "");
    expect(await P.selfClockOn()).toBe(false);
    await set("booksTimeClock", "on");
    const [u] = await db.insert(schema.adminUsers).values({ name: "Yossi", phone: "+18455550441", role: "delivery" }).returning();
    const at = new Date();
    await P.clock(u.id, "in", u.id, at);
    const n = await P.myShiftNow(u.id, at);
    expect(n.open?.staffId).toBe(u.id);
    expect(n.onBreak).toBe(false);
    await P.clock(u.id, "breakStart", u.id, at);
    expect((await P.myShiftNow(u.id, at)).onBreak).toBe(true);
    await P.clock(u.id, "out", u.id, at);
    expect((await P.myShiftNow(u.id, at)).open).toBeNull();
    // the page's action clocks only the signed-in person, never an id from the form
    const src = readFileSync("src/app/admin/clock/actions.ts", "utf8");
    expect(src).toMatch(/P\.clock\(me\.userId,/);
    expect(src).not.toMatch(/staffId/);
  });
});

describe("A620: a shift left open from an earlier day is flagged", () => {
  it("open from yesterday shows; open today and closed shifts do not", async () => {
    await set("booksTimeClock", "on");
    const [u] = await db.insert(schema.adminUsers).values({ name: "Shimon", phone: "+18455550451", role: "delivery" }).returning();
    await P.clock(u.id, "in", null, new Date(Date.UTC(2026, 11, 1, 14)));
    const stale = await P.staleOpenShifts("2026-12-04");
    expect(stale.map((x) => [x.name, x.day])).toContainEqual(["Shimon", "2026-12-01"]);
    expect((await P.staleOpenShifts("2026-12-01")).some((x) => x.name === "Shimon")).toBe(false);
    await P.clock(u.id, "out", null, new Date(Date.UTC(2026, 11, 1, 20)));
    expect((await P.staleOpenShifts("2026-12-04")).some((x) => x.name === "Shimon")).toBe(false);
  });
});

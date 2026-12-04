import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/*
 * Website-First p7 and Complete Rental System p10 (Books plan N3, N4; Dec 3, 2026): one read-only list of money
 * exceptions and a daily reconciliation, shown in Bookkeeping. Off to start.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { dailyReconciliation, exceptionsOn, moneyExceptions } from "@/lib/money-exceptions";
import { BOOKS_OPTIONS } from "@/lib/books-options";

describe("Books plan N3, N4: money exceptions and daily reconciliation", () => {
  it("Off to start; On by Books Options", async () => {
    expect(BOOKS_OPTIONS.find((x) => x.key === "booksMoneyExceptions")!.choices!.map((c) => c.value)).toEqual(["", "on"]);
    expect(await exceptionsOn()).toBe(false);
    await saveSetting("booksMoneyExceptions", "on");
    expect(await exceptionsOn()).toBe(true);
    await saveSetting("booksMoneyExceptions", "");
  });

  it("lists refunds with no answer, waiting requests, open chargebacks, old unmatched deposits and orders not in the books", async () => {
    // made on Dec 3, 2026 (the day checked below), not "now": after midnight the order would fall outside the dates
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-12-20", pickupDate: "2026-12-21", subtotalCents: 9000, totalCents: 9000, paidCents: 9000, createdAt: new Date("2026-12-03T15:00:00Z") }).returning();
    await db.insert(schema.orderRefunds).values({ orderId: o.id, amountCents: 1000, status: "unknown", source: "admin", provider: "sola", createdAt: new Date("2026-12-01T15:00:00Z") });
    await db.insert(schema.orderRefunds).values({ orderId: o.id, amountCents: 500, status: "succeeded", source: "admin", provider: "sola" });
    await db.insert(schema.refundRequests).values({ orderId: o.id, paymentKey: "card:X", amountCents: 700, reason: "x", requestedAt: new Date("2026-12-02T15:00:00Z") });
    await db.insert(schema.bookChargebacks).values({ provider: "sola", orderId: o.id, amountCents: 9000, disputeDate: "2026-11-30", status: "open", reason: "Not recognized" });
    await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: "2026-11-20", description: "DEPOSIT 55", amountCents: 5500 });
    await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: "2026-12-02", description: "DEPOSIT NEW", amountCents: 100 });
    const x = await moneyExceptions("2026-12-03");
    expect(x.map((e) => e.kind)).toEqual(expect.arrayContaining(["refund", "refund_request", "chargeback", "deposit", "books"]));
    expect(x.filter((e) => e.kind === "refund")).toHaveLength(1);
    expect(x.find((e) => e.kind === "refund")!.label).toMatch(/no clear answer/);
    expect(x.filter((e) => e.kind === "deposit").map((e) => e.cents)).toEqual([5500]); // the 1-day-old one is not late yet
    expect(x.find((e) => e.kind === "books")!).toMatchObject({ orderId: o.id });
  });

  it("the daily reconciliation adds the books and bank deposits per day", async () => {
    const d = await dailyReconciliation("2026-11-19", "2026-11-21");
    expect(d.find((r) => r.day === "2026-11-20")).toMatchObject({ bankDepositsCents: 5500 });
  });

  it("read only: the file never writes, refunds or charges", () => {
    expect(readFileSync("src/lib/money-exceptions.ts", "utf8")).not.toMatch(/\.insert\(|\.update\(|\.delete\(|refundOrder|refundPayment|chargeCard/);
  });
});

describe("Books audit Dec 4: Unmatched Deposit Days (Books Option)", () => {
  it("empty: 7 days as before; set: the list follows it; a wrong number is refused", async () => {
    const opt = BOOKS_OPTIONS.find((x) => x.key === "booksDepositLateDays")!;
    expect(opt.text!.check("0")).toBeTruthy();
    expect(opt.text!.check("61")).toBeTruthy();
    expect(opt.text!.check("3")).toBeNull();
    await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: "2027-02-05", description: "DEPOSIT FOUR DAYS", amountCents: 4400 });
    const listed = async () => (await moneyExceptions("2027-02-09")).filter((e) => e.kind === "deposit" && e.cents === 4400).length;
    expect(await listed()).toBe(0);
    await saveSetting("booksDepositLateDays" as never, "3" as never);
    expect(await listed()).toBe(1);
    await saveSetting("booksDepositLateDays" as never, "" as never);
    expect(await listed()).toBe(0);
  });
});


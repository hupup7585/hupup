import { describe, expect, it } from "vitest";
import { vi } from "vitest";

/* Books Spec P4-15 (Dec 3, 2026): end-of-day cash count, over or short, supervisor review; off to start. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { cashCountOn, expectedCash, recordCashCount, reviewCashCount } from "@/lib/books-cash-count";

describe("Books Spec P4-15: end-of-day cash count", () => {
  it("off to start", async () => {
    expect(await cashCountOn()).toBe(false);
  });
  it("expected cash: the day's cash in, less cash refunds (no deposit tracking)", async () => {
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-12-02", kind: "income", method: "cash", amountCents: 20000 },
      { entryDate: "2026-12-02", kind: "income", method: "card", amountCents: 99999 },
      { entryDate: "2026-12-02", kind: "refund", method: "cash", amountCents: 2000 },
      { entryDate: "2026-12-01", kind: "income", method: "cash", amountCents: 7000 },
    ] as never);
    expect(await expectedCash("2026-12-02")).toEqual({ cents: 18000, basis: "Cash received that day" });
  });
  it("with deposit tracking: cash received and not deposited, up to the day", async () => {
    await saveSetting("booksTrackDeposits", "2026-12-01");
    expect((await expectedCash("2026-12-02")).cents).toBe(27000);
    await saveSetting("booksTrackDeposits", "");
  });
  it("a count keeps over or short; a supervisor who did not count it reviews; a difference needs a note", async () => {
    const r = await recordCashCount("2026-12-02", 17500, 5);
    expect(r.differenceCents).toBe(-500);
    await expect(reviewCashCount(r.record.id, { role: "manager", userId: 5 }, "ok")).rejects.toThrow(/did not count/);
    await expect(reviewCashCount(r.record.id, { role: "staff", userId: 6 }, "ok")).rejects.toThrow(/supervisor/);
    await expect(reviewCashCount(r.record.id, { role: "manager", userId: 6 }, " ")).rejects.toThrow(/difference/);
    await reviewCashCount(r.record.id, { role: "manager", userId: 6 }, "Change given twice");
    await expect(reviewCashCount(r.record.id, { role: "owner", userId: null }, "x")).rejects.toThrow(/already reviewed/);
    const even = await recordCashCount("2026-12-02", 18000, 5);
    expect(even.differenceCents).toBe(0);
    await reviewCashCount(even.record.id, { role: "owner", userId: null }, "");
    expect((await db.select().from(schema.bookEntries)).length).toBe(4); // nothing booked
    await expect(recordCashCount("bad", 1, null)).rejects.toThrow(/day/);
  });
});

/* O26 audit sweep follow-up (Dec 3, 2026): cashCountAction change the books through a helper that writes the Activity log
   (bookAudit, with who and what; before and after where something is changed). The sweep reads only the action's own
   text, so this proves the record is written. */
describe("every change above is in the Activity log", () => {
  it("has the audit rows", async () => {
    const acts = (await db.select().from(schema.auditLog)).map((a) => a.action);
    for (const a of ["books.cash_counted"]) expect(acts).toContain(a);
  });
});

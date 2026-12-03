import { describe, expect, it, vi } from "vitest";

/* Books deep check B-17 (Dec 3, 2026): Sola deposit matching. Tolerance $0 and 1 day = today (exact, one day). A
   tolerance matches a deposit near the estimate and offers the difference as a Sola fee (once); 2 or 3 days match a
   batch over days in a row; refunds in the batch come off. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";

const pay = (date: string, cents: number, ref: string, kind: "income" | "refund" = "income") => B.addEntry({ entryDate: date, kind, amountCents: cents, method: "sola", ref }, 1);
const line = async (date: string, cents: number) => (await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: date, description: "SOLA DEPOSIT", amountCents: cents }).returning())[0];
const get = async (id: number) => (await db.select().from(schema.bookBankLines)).find((l) => l.id === id)!;

describe("Sola deposit matching", () => {
  it("$0.37 off: tolerance 0 (today) leaves it unmatched; tolerance $1 matches and offers $0.37 once", async () => {
    await pay("2027-06-07", 11894, "T1");
    await pay("2027-06-07", 11894, "T2");
    const l = await line("2027-06-08", 23038 - 37);
    expect(await B.autoMatch("2.9", "30")).toBe(0);
    expect(await B.autoMatch("2.9", "30", 5, B.solaMatchOptions({}))).toBe(0);
    expect(await B.autoMatch("2.9", "30", 5, B.solaMatchOptions({ booksSolaMatchTolerance: "1.00" }))).toBe(1);
    const m = await get(l.id);
    expect(m.matchedEntryIds).toHaveLength(2);
    expect(m.matchNote).toBe("Sola deposit for 2 payments on 2027-06-07 ($0.37 less than the estimate)");
    expect(await B.solaDifference(l.id, "2.9", "30")).toBe(37);
    const fee = await B.addSolaDifference(l.id, "2.9", "30", null);
    expect(fee).toMatchObject({ kind: "processor_fee", amountCents: 37, entryDate: "2027-06-08", ref: `sola-diff:${l.id}` });
    await expect(B.addSolaDifference(l.id, "2.9", "30", null)).rejects.toThrow("already in the books");
  });

  it("a batch over two days with a refund in it: only with 2 days; 1 day (today) does not match", async () => {
    await pay("2027-07-05", 10000, "D1"); // fee 320
    await pay("2027-07-06", 20000, "D2"); // fee 610
    await pay("2027-07-06", 5000, "R1", "refund");
    const l = await line("2027-07-07", 10000 - 320 + 20000 - 610 - 5000);
    expect(await B.autoMatch("2.9", "30", 5, B.solaMatchOptions({}))).toBe(0);
    expect(await B.autoMatch("2.9", "30", 5, B.solaMatchOptions({ booksSolaBatchDays: "2" }))).toBe(1);
    expect((await get(l.id)).matchNote).toBe("Sola deposit for 2 payments and 1 refund on 2027-07-05 to 2027-07-06");
    expect(await B.solaDifference(l.id, "2.9", "30")).toBe(0);
    await expect(B.addSolaDifference(l.id, "2.9", "30", null)).rejects.toThrow("no difference");
  });

  it("the options are checked: bad values fall back to today's", () => {
    expect(B.solaMatchOptions({ booksSolaMatchTolerance: "abc", booksSolaBatchDays: "9" })).toEqual({ toleranceCents: 0, batchDays: 1 });
    expect(B.solaMatchOptions({ booksSolaMatchTolerance: "75", booksSolaBatchDays: "3" })).toEqual({ toleranceCents: 0, batchDays: 3 });
  });
});

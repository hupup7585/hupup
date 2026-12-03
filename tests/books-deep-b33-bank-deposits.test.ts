import { describe, expect, it, vi } from "vitest";

/* Books deep check B-33 (Dec 3, 2026): cash and checks stay "not deposited" until the Owner records the bank deposit;
   the bank matcher matches the deposit's total; Off (no start date) shows nothing and changes no matching. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import * as D from "@/lib/books-deposits";
import { saveSetting } from "@/lib/settings";

describe("cash and checks until deposited", () => {
  it("off: nothing listed and a deposit is refused", async () => {
    await B.addEntry({ entryDate: "2027-03-01", kind: "income", amountCents: 5_000, method: "cash" }, null);
    expect(await D.undeposited()).toEqual([]);
    await expect(D.makeDeposit([1], "2027-03-02", null)).rejects.toThrow("off");
  });

  it("on: lines group into one deposit, once; the bank line matches the group's total", async () => {
    await saveSetting("booksTrackDeposits", "2027-04-01");
    const old = await B.addEntry({ entryDate: "2027-03-31", kind: "income", amountCents: 1_000, method: "cash" }, null);
    const a = await B.addEntry({ entryDate: "2027-04-02", kind: "income", amountCents: 12_000, method: "cash" }, null);
    const c = await B.addEntry({ entryDate: "2027-04-03", kind: "income", amountCents: 8_000, method: "check", checkNo: "2201" }, null);
    await B.addEntry({ entryDate: "2027-04-03", kind: "income", amountCents: 9_900, method: "zelle" }, null);
    const fixed = await B.addEntry({ entryDate: "2027-04-03", kind: "income", amountCents: 700, method: "cash" }, null);
    await B.reverseEntry(fixed.id, "Typed twice", null, "2027-04-04");
    expect((await D.undeposited()).map((e) => e.id)).toEqual([a.id, c.id]);
    expect((await D.undeposited()).some((e) => e.id === old.id)).toBe(false);
    await expect(D.makeDeposit([a.id, c.id], "2027-04-02", null)).rejects.toThrow("before the money");
    const dep = await D.makeDeposit([a.id, c.id], "2027-04-05", null);
    expect(dep.totalCents).toBe(20_000);
    expect(await D.undeposited()).toEqual([]);
    await expect(D.makeDeposit([a.id], "2027-04-06", null)).rejects.toThrow("already deposited");
    const [line] = await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: "2027-04-06", description: "DEPOSIT", amountCents: 20_000 }).returning();
    expect(await B.autoMatch("2.9", "30")).toBe(1);
    const [after] = await db.select().from(schema.bookBankLines).where(eq(schema.bookBankLines.id, line.id));
    expect(after.matchedEntryIds).toEqual([a.id, c.id]);
    expect(after.matchNote).toContain("Bank deposit of 2027-04-05");
    await saveSetting("booksTrackDeposits", "");
  });
});

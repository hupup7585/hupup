import { describe, expect, it, vi } from "vitest";

/* Books deep check B-28 (Dec 3, 2026): "Opening balance not set" on the balance sheet download while no opening date is
   set (gone once set); the bank balance from a statement is compared with the books' cash that day. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import * as B from "@/lib/books";
import { saveSetting } from "@/lib/settings";

describe("opening and bank balance", () => {
  it("the note shows with no opening date and hides once it is set", async () => {
    const R = await import("@/lib/books-reports");
    const has = async () => JSON.stringify(await R.buildBookReport("balance-sheet", "2027-01-01", "2027-03-31")).includes(R.OPENING_NOT_SET);
    expect(await has()).toBe(true);
    await saveSetting("bookOpeningDate", "2027-01-01");
    await saveSetting("bookOpeningCashCents", "100000");
    expect(await has()).toBe(false);
  });

  it("the bank balance and the books' cash that day, with the difference", async () => {
    const R = await import("@/lib/books-reports");
    expect(await R.bankCheck()).toBeNull();
    await B.addEntry({ entryDate: "2027-02-10", kind: "income", amountCents: 50_000, method: "cash" }, null);
    await B.addEntry({ entryDate: "2027-02-12", kind: "expense", amountCents: 12_000, method: "bank", category: "Fuel and vehicle" }, null);
    await saveSetting("booksBankBalance", "1,380.00 on 2027-02-28");
    expect(await R.bankCheck()).toEqual({ date: "2027-02-28", bankCents: 138_000, booksCents: 138_000, differenceCents: 0 });
    await saveSetting("booksBankBalance", "1,379.63 on 2027-02-28");
    expect((await R.bankCheck())?.differenceCents).toBe(-37);
    expect(R.parseBankBalance("lots")).toBeNull();
  });
});

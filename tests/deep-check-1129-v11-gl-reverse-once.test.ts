import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V11 (GL posting is off until the accountant setup): a $500 entry reversed by the
   person who prepared it waits for a second approver; the original stayed "posted", so Reverse could be pressed again,
   and with both reversals approved the trial balance showed the sale reversed twice. Now one reversal per entry, and
   approving the waiting reversal marks the original reversed. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { createJournal, postJournal, reverseJournal, trialBalance } from "@/lib/gl";

describe("V11 a journal entry is reversed once", () => {
  it("reversal waiting for approval: a second Reverse is refused; approving it marks the original reversed", async () => {
    await saveSetting("glFiscalYearStartMonth", "1");
    await saveSetting("glAccountingMethod", "cash");
    await saveSetting("glChartApprovedBy", "R. Accountant CPA");
    await saveSetting("glChartApprovedOn", "2026-11-08");
    await saveSetting("glApprovalThresholdCents", "50000");
    const cash = (await db.insert(schema.glAccounts).values({ code: "1000", name: "Checking", type: "asset" }).returning())[0];
    const income = (await db.insert(schema.glAccounts).values({ code: "4000", name: "Rental income", type: "income" }).returning())[0];
    const sale = await createJournal({ entryDate: "2026-11-03", memo: "Sale", lines: [{ accountId: cash.id, debitCents: 50000, creditCents: 0 }, { accountId: income.id, debitCents: 0, creditCents: 50000 }], preparedBy: 2 });
    await postJournal(sale.id, 1);
    const r1 = await reverseJournal(sale.id, "entered twice", 2, "2026-11-04");
    expect(r1.status).toBe("pending");
    await expect(reverseJournal(sale.id, "entered twice", 2, "2026-11-04")).rejects.toThrow(/already has a reversal/);
    await postJournal(r1.id, 1);
    expect((await db.select().from(schema.journalEntries).where(eq(schema.journalEntries.id, sale.id)))[0].status).toBe("reversed");
    const tb = await trialBalance("2026-11-30");
    expect(tb.lines).toEqual([]); // the sale and its one reversal cancel out
  });

  it("deep check Nov 30 03:00 Z23: two Reverse clicks at the same moment make one reversal", async () => {
    const cash = (await db.insert(schema.glAccounts).values({ code: "1010", name: "Checking 2", type: "asset" }).returning())[0];
    const income = (await db.insert(schema.glAccounts).values({ code: "4010", name: "Rental income 2", type: "income" }).returning())[0];
    const sale = await createJournal({ entryDate: "2026-11-05", memo: "Sale 2", lines: [{ accountId: cash.id, debitCents: 10000, creditCents: 0 }, { accountId: income.id, debitCents: 0, creditCents: 10000 }], preparedBy: 2 });
    await postJournal(sale.id, 1);
    await Promise.allSettled([reverseJournal(sale.id, "twice", 1, "2026-11-06"), reverseJournal(sale.id, "twice", 1, "2026-11-06")]);
    const rev = (await db.select().from(schema.journalEntries).where(eq(schema.journalEntries.reversesId, sale.id)));
    expect(rev).toHaveLength(1);
  });
});

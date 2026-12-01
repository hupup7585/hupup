import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 17:58 D19: a posted journal entry on an account turned off later could never be reversed
   (the reversal went through createJournal's "every line needs an active account" check). A reversal may keep the
   accounts it undoes; a new entry still needs active accounts. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { createJournal, postJournal, reverseJournal, trialBalance } from "@/lib/gl";

describe("D19 reverse an entry whose account was turned off", () => {
  it("the reversal is made and posted; a new entry on the off account is still refused", async () => {
    await saveSetting("glFiscalYearStartMonth", "1");
    await saveSetting("glAccountingMethod", "cash");
    await saveSetting("glChartApprovedBy", "R. Accountant CPA");
    await saveSetting("glChartApprovedOn", "2026-11-08");
    const cash = (await db.insert(schema.glAccounts).values({ code: "1000", name: "Checking", type: "asset" }).returning())[0];
    const old = (await db.insert(schema.glAccounts).values({ code: "4900", name: "Old income", type: "income" }).returning())[0];
    const sale = await createJournal({ entryDate: "2026-11-03", memo: "Sale", lines: [{ accountId: cash.id, debitCents: 10000, creditCents: 0 }, { accountId: old.id, debitCents: 0, creditCents: 10000 }], preparedBy: 1 });
    await postJournal(sale.id, 1);
    await db.update(schema.glAccounts).set({ active: false }).where(eq(schema.glAccounts.id, old.id));
    const r = await reverseJournal(sale.id, "wrong account", 1, "2026-11-04");
    expect(r.status).toBe("posted");
    expect((await trialBalance("2026-11-30")).lines).toEqual([]);
    await expect(createJournal({ entryDate: "2026-11-05", memo: "New", lines: [{ accountId: cash.id, debitCents: 100, creditCents: 0 }, { accountId: old.id, debitCents: 0, creditCents: 100 }], preparedBy: 1 })).rejects.toThrow(/active account/);
  });
});

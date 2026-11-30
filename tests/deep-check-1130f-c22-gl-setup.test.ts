import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 15:00 C22: Ledger setup with "Approve" ticked and no accountant name showed the error but had already
   saved the fiscal month, method and approval amount. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner" }), requireOwner: async () => ({ userId: null, role: "owner" }), requireStaff: async () => ({ userId: null, role: "owner" }) }));

import { getSettings } from "@/lib/settings";
import { saveGlSetupAction } from "@/app/admin/(app)/bookkeeping/gl-actions";

describe("C22: nothing is saved when the approval has no name", () => {
  it("the fiscal month stays as it was", async () => {
    const before = (await getSettings()).glFiscalYearStartMonth;
    const f = new FormData();
    f.set("fiscalStart", "7");
    f.set("method", "accrual");
    f.set("approve", "on");
    await saveGlSetupAction(f).catch(() => undefined);
    expect((await getSettings()).glFiscalYearStartMonth).toBe(before);
  });
});

describe("C22: posting checks the accounts are still active", () => {
  it("a draft whose account was switched off since is not posted", async () => {
    const { db, schema } = await import("@/lib/db");
    const { eq } = await import("drizzle-orm");
    const { saveSetting } = await import("@/lib/settings");
    const { createJournal, postJournal } = await import("@/lib/gl");
    await saveSetting("glFiscalYearStartMonth", "1");
    await saveSetting("glAccountingMethod", "cash");
    await saveSetting("glChartApprovedBy", "R. Accountant CPA");
    await saveSetting("glChartApprovedOn", "2026-11-08");
    await saveSetting("glApprovalThresholdCents", "");
    const cash = (await db.insert(schema.glAccounts).values({ code: "1090", name: "Old checking", type: "asset" }).returning())[0];
    const income = (await db.insert(schema.glAccounts).values({ code: "4090", name: "Income C22", type: "income" }).returning())[0];
    const e = await createJournal({ entryDate: "2026-11-03", memo: "Sale", lines: [{ accountId: cash.id, debitCents: 1000, creditCents: 0 }, { accountId: income.id, debitCents: 0, creditCents: 1000 }], preparedBy: 2 });
    await db.update(schema.glAccounts).set({ active: false }).where(eq(schema.glAccounts.id, cash.id));
    await expect(postJournal(e.id, 1)).rejects.toThrow(/active account/);
    expect((await db.select().from(schema.journalEntries).where(eq(schema.journalEntries.id, e.id)))[0].status).not.toBe("posted");
  });
});

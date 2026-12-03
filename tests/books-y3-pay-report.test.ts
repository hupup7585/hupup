import { describe, expect, it, vi } from "vitest";

/* Y3 (built behind a Books Options choice; today stays): pay by person, Owner only, a report that never pays anyone. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const me = { userId: null as number | null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { payReport, payReportOn } from "@/lib/books-more-reports";
import { planReport } from "@/lib/books-plan-exports";

describe("Y3: pay by person", () => {
  it("off to start; on: contractor payments and wage expenses by person and month; Owner only; nothing is paid", async () => {
    expect(await payReportOn()).toBe(false);
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-11-03", kind: "contractor", personName: "Yossi K", amountCents: 20000, method: "check" },
      { entryDate: "2026-11-10", kind: "contractor", personName: "yossi k ", amountCents: 5000, method: "check" },
      { entryDate: "2026-11-12", kind: "expense", category: "Payroll", party: "Moshe B", amountCents: 70000, method: "check" },
      { entryDate: "2026-11-12", kind: "expense", category: "Fuel", party: "Shell", amountCents: 9000, method: "card" },
    ] as never);
    const before = (await db.select().from(schema.bookEntries)).length;
    expect(await planReport("pay", "2026-11-01", "2026-11-30", "2026-12-03")).toBeNull();
    await saveSetting("booksRptPay", "on");
    expect(await payReport("2026-11-01", "2026-11-30")).toEqual([
      { person: "Moshe B", month: "2026-11", contractorCents: 0, wagesCents: 70000, payments: 1, totalCents: 70000 },
      { person: "Yossi K", month: "2026-11", contractorCents: 25000, wagesCents: 0, payments: 2, totalCents: 25000 },
    ]);
    expect((await planReport("pay", "2026-11-01", "2026-11-30", "2026-12-03"))![0].rows).toHaveLength(2);
    me.role = "manager";
    expect(await planReport("pay", "2026-11-01", "2026-11-30", "2026-12-03")).toBeNull();
    expect((await db.select().from(schema.bookEntries)).length).toBe(before);
  });
});

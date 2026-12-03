import { describe, expect, it, vi } from "vitest";

/* D5 (built behind a Books Options choice; today stays): invoices in the daily reconciliation. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { dailyReconciliation } from "@/lib/money-exceptions";

describe("D5: invoices in the daily reconciliation", () => {
  it("empty: no invoice columns; on: invoices issued and invoice payments by day (a refund comes off; void is left out)", async () => {
    const [inv] = await db.insert(schema.bookInvoices).values({ kind: "invoice", customerName: "School", issueDate: "2026-12-01", dueDate: "2026-12-31", amountCents: 50000 } as never).returning();
    await db.insert(schema.bookInvoices).values({ kind: "invoice", customerName: "Void", issueDate: "2026-12-01", dueDate: "2026-12-31", amountCents: 9999, status: "void" } as never);
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-12-02", kind: "income", party: "School", amountCents: 30000, invoiceId: inv.id, method: "check" },
      { entryDate: "2026-12-02", kind: "refund", party: "School", amountCents: 5000, invoiceId: inv.id, method: "check" },
    ] as never);
    const before = await dailyReconciliation("2026-12-01", "2026-12-03");
    expect(before.every((d) => !("invoicesIssuedCents" in d))).toBe(true);
    await saveSetting("booksDailyReconInvoices", "on");
    const after = await dailyReconciliation("2026-12-01", "2026-12-03");
    expect(after.find((d) => d.day === "2026-12-01")).toMatchObject({ invoicesIssuedCents: 50000, invoicePaymentsCents: 0 });
    expect(after.find((d) => d.day === "2026-12-02")).toMatchObject({ invoicesIssuedCents: 0, invoicePaymentsCents: 25000 });
  });
});

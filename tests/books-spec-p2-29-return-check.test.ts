import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-29 (Dec 3, 2026): the sales tax return checked against the books before filing. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { saveSetting } from "@/lib/settings";
import { addEntry } from "@/lib/books";
import { returnCheck } from "@/lib/books-tax-checklist";

describe("Books Spec P2-29: return against the books", () => {
  it("tax on the return equals the books; refunds, use tax, paid and left to pay", async () => {
    await addEntry({ entryDate: "2026-07-10", kind: "income", category: "Rentals", amountCents: 10813, taxCents: 813, method: "cash" } as never, null);
    await addEntry({ entryDate: "2026-07-20", kind: "income", category: "Rentals", amountCents: 21626, taxCents: 1626, method: "cash" } as never, null);
    await addEntry({ entryDate: "2026-08-02", kind: "refund", category: "Rentals", amountCents: 10813, taxCents: 813, method: "cash" } as never, null);
    await addEntry({ entryDate: "2026-08-05", kind: "expense", category: "Supplies", amountCents: 10000, method: "cash", party: "Online store" } as never, null);
    let rc = await returnCheck("2026-06-01", "2026-08-31", "2026-Q2");
    expect(rc.refundTaxCents).toBe(813);
    expect(rc.booksTaxCents).toBe(1626);
    expect(rc.returnTaxCents).toBe(rc.booksTaxCents);
    expect(rc.differenceCents).toBe(0);
    expect(rc.useTaxCents).toBeNull();
    expect(rc.leftToPayCents).toBe(1626);
    expect(rc.payableAtEndCents).toBe(1626);

    await saveSetting("booksUseTaxCategories", "Supplies");
    await saveSetting("booksUseTaxRate", "8.125");
    await addEntry({ entryDate: "2026-09-10", kind: "expense", category: "Sales tax", amountCents: 1000, method: "check", checkNo: "101", taxPeriod: "2026-Q2" } as never, null);
    rc = await returnCheck("2026-06-01", "2026-08-31", "2026-Q2");
    expect(rc.useTaxCents).toBe(813);
    expect(rc.paidCents).toBe(1000);
    expect(rc.leftToPayCents).toBe(1626 + 813 - 1000);
  });
});

import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-33 (Dec 3, 2026): use tax on purchases with no sales tax; off until categories and a rate are set. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { useTaxFor, useTaxSetup } from "@/lib/books-use-tax";

describe("Books Spec P2-33: use tax", () => {
  it("off to start, and with only one of the two set", async () => {
    expect(await useTaxSetup()).toBeNull();
    await saveSetting("booksUseTaxCategories", "Equipment, Supplies");
    expect(await useTaxFor("2026-09-01", "2026-11-30")).toBeNull();
  });
  it("purchases in the categories with no sales tax, corrected ones left out", async () => {
    await saveSetting("booksUseTaxRate", "8.125");
    const rows = await db.insert(schema.bookEntries).values([
      { entryDate: "2026-10-01", kind: "expense", category: "Equipment", amountCents: 100000, party: "Online Shop" },
      { entryDate: "2026-10-02", kind: "expense", category: "Equipment", amountCents: 50000, taxCents: 4000, party: "Local Store" },
      { entryDate: "2026-10-03", kind: "expense", category: "Fuel", amountCents: 9000 },
      { entryDate: "2026-10-04", kind: "expense", category: "Supplies", amountCents: 20000, party: "Mistake" },
    ] as never).returning();
    await db.insert(schema.bookEntries).values({ entryDate: "2026-10-05", kind: "expense", category: "Supplies", amountCents: -20000, correctsId: rows[3].id } as never);
    const u = (await useTaxFor("2026-09-01", "2026-11-30"))!;
    expect(u.rows.map((r) => r.vendor)).toEqual(["Online Shop"]);
    expect(u.useTaxCents).toBe(8125);
    expect(u.ratePct).toBe(8.125);
  });
});

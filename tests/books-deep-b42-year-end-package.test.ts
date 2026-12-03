import { describe, expect, it, vi } from "vitest";

/* Books deep check B-42 (Dec 3, 2026): the year-end package zip has every part, the year's receipts, and works for an
   empty year. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { readZip } from "@/lib/zip";

describe("year-end package", () => {
  it("lists every part and the year's receipts", async () => {
    const [f] = await db.insert(schema.bookFiles).values({ name: "fuel.pdf", contentType: "application/pdf", sizeBytes: 1, data: Buffer.from("x") } as never).returning();
    await B.addEntry({ entryDate: "2027-05-05", kind: "expense", amountCents: 9_000, method: "cash", category: "Fuel and vehicle", fileId: f.id }, null);
    await B.addEntry({ entryDate: "2027-05-06", kind: "income", amountCents: 20_000, method: "cash" }, null);
    const { buildYearEndPackage } = await import("@/lib/books-year-end");
    const p = await buildYearEndPackage(2027);
    const names = readZip(p.zip).map((x) => x.name);
    for (const part of ["00 Contents.txt", "01 Profit and loss by month 2027.xlsx", "02 Balance sheet 2027-12-31.xlsx", "03 Sales tax 2027.xlsx", "04 Tax-exempt sales 2027.xlsx", "05 Staff and contractors 1099 2027.xlsx", "06 Equipment depreciation 2027.xlsx", "07 Mileage 2027.xlsx", "08 Expenses by category 2027.xlsx", "09 Ledger 2027.xlsx", "10 QuickBooks Desktop 2027.iif", "10 QuickBooks Online 2027.csv", `11 Receipts/${f.id}-fuel.pdf`]) expect(names).toContain(part);
    expect(names.filter((n) => n.startsWith("03 Sales tax return"))).toHaveLength(4);
    expect(p.receipts).toBe(1);
  });

  it("an empty year still makes the package", async () => {
    const { buildYearEndPackage } = await import("@/lib/books-year-end");
    const p = await buildYearEndPackage(2031);
    expect(readZip(p.zip).length).toBeGreaterThan(12);
    expect(p.receipts).toBe(0);
  });
});

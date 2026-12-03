import { describe, expect, it, vi } from "vitest";

/* Books Spec P5-5 (Dec 3, 2026): the month-end package for the accountant; off to start; account numbers masked. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
const sheetsSeen: { name: string; rows: unknown[][] }[][] = [];
vi.mock("@/lib/xlsx", async (orig) => {
  const real = await orig<typeof import("@/lib/xlsx")>();
  return { ...real, buildXlsx: (s: { name: string; rows: unknown[][] }[]) => (sheetsSeen.push(s), real.buildXlsx(s as never)) };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<object>()), currentStaff: async () => ({ userId: 1, role: "owner", name: "Owner" }) }));

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { saveSetting } from "@/lib/settings";
import { readZip } from "@/lib/zip";
import { buildMonthEndPackage, monthEndOn } from "@/lib/books-year-end";
import { GET } from "@/app/api/admin/books/month-end/route";

describe("Books Spec P5-5: month-end package", () => {
  it("off to start: the download is not found", async () => {
    expect(await monthEndOn()).toBe(false);
    expect((await GET(new Request("http://x/api/admin/books/month-end?month=2026-11"))).status).toBe(404);
  });

  it("every part, only the month's receipts, unmatched bank lines with account numbers masked", async () => {
    await saveSetting("booksMonthEndPackage", "on");
    const [f] = await db.insert(schema.bookFiles).values({ name: "fuel.pdf", contentType: "application/pdf", sizeBytes: 1, data: Buffer.from("x") } as never).returning();
    const [g] = await db.insert(schema.bookFiles).values({ name: "other.pdf", contentType: "application/pdf", sizeBytes: 1, data: Buffer.from("y") } as never).returning();
    await B.addEntry({ entryDate: "2026-11-05", kind: "expense", amountCents: 9_000, method: "cash", category: "Fuel", fileId: f.id }, null);
    await B.addEntry({ entryDate: "2026-10-05", kind: "expense", amountCents: 1_000, method: "cash", category: "Fuel", fileId: g.id }, null);
    await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: "2026-11-09", description: "TRANSFER TO CHK 123456789", amountCents: -5000 });
    const p = await buildMonthEndPackage("2026-11");
    const names = readZip(p.zip).map((x) => x.name);
    for (const part of ["00 Contents.txt", "01 Profit and loss 2026-11.xlsx", "02 Balance sheet 2026-11-30.xlsx", "03 Sales tax 2026-11.xlsx", "05 Owed to and by the business 2026-11-30.xlsx", "08 Ledger 2026-11.xlsx", "09 Bank lines not matched 2026-11.xlsx", "10 QuickBooks Desktop 2026-11.iif", "10 QuickBooks Online 2026-11.csv"]) expect(names).toContain(part);
    expect(p.receipts).toBe(1);
    expect(p.unmatched).toBe(1);
    expect(names.some((n) => n.includes("other.pdf"))).toBe(false);
    const notMatched = sheetsSeen.find((s) => s[0]?.name === "Not matched")!;
    expect(notMatched[0].rows).toEqual([["2026-11-09", "bank", "TRANSFER TO CHK ...6789", -50]]);
    await expect(buildMonthEndPackage("2026-13")).rejects.toThrow();
    const r = await GET(new Request("http://x/api/admin/books/month-end?month=2026-11"));
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Disposition")).toContain("hupup-month-end-2026-11.zip");
  });
});

import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-37 (Dec 3, 2026): a bill's lines, tax and purchase order; off to start; the books do not change. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { addRecord } from "@/lib/books-records";
import { billDetails, billLinesOn, parseLines, saveBillLines } from "@/lib/books-bill-lines";

const bill = async (cents: number, status = "open") => (await db.insert(schema.bookBills).values({ vendor: "Hardware Store", billDate: "2026-12-01", dueDate: "2026-12-15", amountCents: cents, status }).returning())[0].id;

describe("Books Spec P2-37: bill lines", () => {
  it("parses lines; the last comma starts the amount", () => {
    expect(parseLines("Stakes, large, 120.00\n\n Tarps,$80")).toEqual([
      { description: "Stakes, large", cents: 12000 },
      { description: "Tarps", cents: 8000 },
    ]);
    expect(() => parseLines("Stakes 120")).toThrow("Line 1");
    expect(() => parseLines("Stakes, -5")).toThrow("Line 1");
  });

  it("off to start; on: lines must add up; the purchase order must exist; one per bill; no entries made", async () => {
    expect(await billLinesOn()).toBe(false);
    await saveSetting("booksBillLines", "on");
    const id = await bill(21625);
    await expect(saveBillLines({ billId: id, linesText: "Stakes, 120.00\nTarps, 80.00", tax: "" }, null)).rejects.toThrow("add up to 200.00; the bill is 216.25");
    await expect(saveBillLines({ billId: id, linesText: "Stakes, 120.00\nTarps, 80.00", tax: "16.25", poNumber: "PO-9" }, null)).rejects.toThrow("no purchase order number PO-9");
    await addRecord({ kind: "purchase_order", title: "Stakes", details: { vendorName: "Hardware Store", items: "Stakes, tarps", number: "PO-9" }, amountCents: 20000, userId: null });
    const before = (await db.select().from(schema.bookEntries)).length;
    const d = await saveBillLines({ billId: id, linesText: "Stakes, 120.00\nTarps, 80.00", tax: "16.25", poNumber: "po-9" }, null);
    expect(d).toMatchObject({ billId: id, taxCents: 1625, poNumber: "po-9", poCents: 20000 });
    expect(d.lines).toHaveLength(2);
    await saveBillLines({ billId: id, linesText: "Stakes and tarps, 216.25", tax: "" }, null);
    const again = (await billDetails([id])).get(id)!;
    expect(again.lines).toEqual([{ description: "Stakes and tarps", cents: 21625 }]);
    expect(again.poNumber).toBeNull();
    expect((await db.select().from(schema.bookRecords)).filter((r) => r.kind === "bill_lines")).toHaveLength(1);
    expect((await db.select().from(schema.bookEntries)).length).toBe(before);
    const [b] = await db.select().from(schema.bookBills);
    expect(b.amountCents).toBe(21625);
  });

  it("a voided bill takes no lines", async () => {
    const id = await bill(1000, "void");
    await expect(saveBillLines({ billId: id, linesText: "X, 10" }, null)).rejects.toThrow("voided");
  });
});

import { describe, expect, it, vi } from "vitest";

/* D1 (built as far as it is free; money waits for Abraham): accounting sync preview; nothing is connected or sent. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { readFileSync } from "node:fs";
import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { syncPreview } from "@/lib/books-accounting-sync";

describe("D1: accounting sync preview", () => {
  it("off to start; QuickBooks Online and Xero journals balance; no network code", async () => {
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-11-03", kind: "income", party: "Cohen", amountCents: 10800, taxCents: 800, method: "card" },
      { entryDate: "2026-11-04", kind: "expense", category: "Fuel", party: "Shell", amountCents: 5000, method: "card" },
    ] as never);
    expect(await syncPreview("2026-11-01", "2026-11-30")).toBeNull();
    await saveSetting("booksAccountingSync", "qbo");
    const q = (await syncPreview("2026-11-01", "2026-11-30"))!;
    expect(q.count).toBe(2);
    expect(q.cost).toMatch(/\$38 a month/);
    for (const j of q.items as { Line: { Amount: number; JournalEntryLineDetail: { PostingType: string } }[] }[]) {
      const dr = j.Line.filter((l) => l.JournalEntryLineDetail.PostingType === "Debit").reduce((t, l) => t + l.Amount, 0);
      const cr = j.Line.filter((l) => l.JournalEntryLineDetail.PostingType === "Credit").reduce((t, l) => t + l.Amount, 0);
      expect(Math.round(dr * 100)).toBe(Math.round(cr * 100));
    }
    expect(JSON.stringify(q.items[0])).toContain("Sales Tax Payable");
    await saveSetting("booksAccountingSync", "xero");
    const x = (await syncPreview("2026-11-01", "2026-11-30"))!;
    for (const j of x.items as { JournalLines: { LineAmount: number }[] }[]) expect(Math.round(j.JournalLines.reduce((t, l) => t + l.LineAmount, 0) * 100)).toBe(0);
    const src = readFileSync("src/lib/books-accounting-sync.ts", "utf8");
    expect(src).not.toMatch(/\bfetch\(|https?:\/\//);
  });
});

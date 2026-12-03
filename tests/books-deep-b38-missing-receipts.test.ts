import { describe, expect, it, vi } from "vitest";

/* Books deep check B-38 (Dec 3, 2026): with "Ask for a Receipt Over" set, expenses above it with no receipt file are
   listed; off (empty) lists nothing. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";
import { saveSetting } from "@/lib/settings";

describe("missing receipts", () => {
  it("off lists nothing; on lists big expenses with no receipt", async () => {
    const R = await import("@/lib/books-reports");
    const big = await B.addEntry({ entryDate: "2027-02-02", kind: "expense", amountCents: 20_000, method: "cash", category: "Fuel and vehicle", party: "Shell" }, null);
    await B.addEntry({ entryDate: "2027-02-02", kind: "expense", amountCents: 4_000, method: "cash", category: "Fuel and vehicle" }, null);
    const [file] = await db.insert(schema.bookFiles).values({ name: "r.pdf", contentType: "application/pdf", sizeBytes: 1, data: Buffer.from("x") } as never).returning();
    await B.addEntry({ entryDate: "2027-02-03", kind: "expense", amountCents: 30_000, method: "cash", category: "Repairs", fileId: file.id }, null);
    const fixed = await B.addEntry({ entryDate: "2027-02-04", kind: "expense", amountCents: 50_000, method: "cash", category: "Repairs" }, null);
    await B.reverseEntry(fixed.id, "Wrong amount", null, "2027-02-05");
    expect(await R.missingReceipts("2027-01-01", "2027-12-31")).toBeNull();
    await saveSetting("booksReceiptOver", "75.00");
    const m = await R.missingReceipts("2027-01-01", "2027-12-31");
    expect(m?.overCents).toBe(7_500);
    expect(m?.rows.map((e) => e.id)).toEqual([big.id]);
    expect(R.parseReceiptOver("lots")).toBeNull();
  });
});

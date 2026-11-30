import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 15:00 C16: the aging report for a past period (Last month) listed invoices issued after its last day,
   while the balance sheet for that day said customers owed $0. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { createDoc } from "@/lib/invoices";
import { balanceSheet, buildBookReport } from "@/lib/books-reports";

describe("C16: aging for a past period is as of its last day", () => {
  it("an invoice issued after the period is not listed", async () => {
    await createDoc({ kind: "invoice", customerName: "Later School", issueDate: "2026-11-20", lines: [{ description: "Bouncer", qty: 1, unitCents: 10000 }], issue: true } as never, 1);
    expect((await balanceSheet("2026-10-31")).ar).toBe(0);
    const [rec] = await buildBookReport("aging" as never, "2026-10-01", "2026-10-31");
    expect(rec.rows).toEqual([]);
  });
});

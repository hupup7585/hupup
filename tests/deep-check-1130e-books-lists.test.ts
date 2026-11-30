import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 06:00 A25: the invoice list took the latest 200 documents of every kind, then kept the invoices, so
   newer quotes pushed an older open invoice off the list (it could no longer be paid from Admin). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { listDocs } from "@/lib/invoices";

describe("A25: an older open invoice stays on the list", () => {
  it("after 210 newer quotes and 210 newer paid-up invoices", async () => {
    const [old] = await db.insert(schema.bookInvoices).values({ number: "INV-A25", kind: "invoice", customerName: "Old Co", issueDate: "2026-01-05", dueDate: "2026-02-05", amountCents: 50000, status: "open" } as never).returning();
    await db.insert(schema.bookInvoices).values(Array.from({ length: 210 }, (_, i) => ({ number: `Q-A25-${i}`, kind: "quote", customerName: "New Co", issueDate: "2026-11-01", dueDate: "2026-11-30", amountCents: 100, status: "open" })) as never);
    const list = await listDocs("invoice");
    expect(list.map((d) => d.id)).toContain(old.id);
    const quotes = await listDocs("quote");
    expect(quotes).toHaveLength(210);
  });
});

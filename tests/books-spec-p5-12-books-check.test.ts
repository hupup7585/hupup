import { describe, expect, it, vi } from "vitest";

/* Books Spec P5-12, P5-27 (Dec 3, 2026): the Books check; off to start; read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { booksCheck, healthOn } from "@/lib/books-health";

describe("Books Spec P5-12, P5-27: Books check", () => {
  it("off to start; empty books: nothing", async () => {
    expect(await healthOn()).toBe(false);
    await saveSetting("booksHealthCheck", "on");
    expect(await booksCheck("2026-12-03")).toEqual([]);
  });
  it("finds duplicates, no category, unbalanced journals, unusual refunds and expenses; changes nothing", async () => {
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-11-01", kind: "income", amountCents: 25000, party: "Cohen" },
      { entryDate: "2026-11-02", kind: "income", amountCents: 25000, party: " cohen " },
      { entryDate: "2026-11-20", kind: "income", amountCents: 25000, party: "Cohen" },
      { entryDate: "2026-11-05", kind: "expense", amountCents: 1200, party: "Shop" },
      ...[1, 2, 3, 4].map((i) => ({ entryDate: `2026-0${i + 4}-10`, kind: "expense", category: "Fuel", amountCents: 5000 })),
      { entryDate: "2026-11-25", kind: "expense", category: "Fuel", amountCents: 40000 },
    ] as never);
    await db.insert(schema.bookBills).values([
      { vendor: "Rent LLC", amountCents: 90000, billDate: "2026-11-01", dueDate: "2026-11-10" },
      { vendor: "rent llc", amountCents: 90000, billDate: "2026-11-03", dueDate: "2026-11-10" },
    ]);
    const [j] = await db.insert(schema.journalEntries).values({ entryDate: "2026-11-15", memo: "bad", status: "draft", totalCents: 100 } as never).returning();
    await db.insert(schema.journalLines).values([{ entryId: j.id, accountId: 1, debitCents: 100 }, { entryId: j.id, accountId: 2, creditCents: 90 }] as never);
    const before = JSON.stringify(await db.select().from(schema.bookEntries));
    const kinds = (await booksCheck("2026-12-03")).map((x) => x.kind).sort();
    expect(kinds).toEqual(["duplicate_bill", "duplicate_payment", "unbalanced", "uncategorized", "unusual_expense"]);
    expect(JSON.stringify(await db.select().from(schema.bookEntries))).toBe(before);
  });
});

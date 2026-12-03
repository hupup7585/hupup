import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-9 (Dec 3, 2026): parent customer groups; empty to start; read only. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { groupReport, parseGroups } from "@/lib/books-customer-groups";
import { BOOKS_OPTIONS } from "@/lib/books-options";

describe("Books Spec P2-9: customer groups", () => {
  it("lines are checked; a member in two groups is refused", () => {
    expect(parseGroups("District = A School; B School").groups).toEqual([{ parent: "District", members: ["A School", "B School"] }]);
    expect(parseGroups("District A School").error).toMatch(/Parent = Member/);
    expect(parseGroups("One = A\nTwo = a").error).toMatch(/in two groups/);
    expect(BOOKS_OPTIONS.find((o) => o.key === "booksCustomerGroups")!.text!.check("x")).toMatch(/Parent = Member/);
  });
  it("empty to start; with groups: paid less refunds and still owed, per member", async () => {
    expect(await groupReport("2026-01-01", "2026-12-31")).toBeNull();
    await saveSetting("booksCustomerGroups", "District = A School; B School");
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-10-01", kind: "income", amountCents: 30000, party: "A School" },
      { entryDate: "2026-10-05", kind: "refund", amountCents: 5000, party: "a school" },
      { entryDate: "2026-10-06", kind: "income", amountCents: 10000, party: "B School" },
      { entryDate: "2026-10-07", kind: "income", amountCents: 99999, party: "Someone Else" },
    ] as never);
    await db.insert(schema.bookInvoices).values({ kind: "invoice", customerName: "B School", issueDate: "2026-11-01", dueDate: "2026-12-01", amountCents: 20000 } as never);
    const g = (await groupReport("2026-01-01", "2026-12-31"))!;
    expect(g[0]).toMatchObject({ parent: "District", paidCents: 35000, owedCents: 20000 });
    expect(g[0].members).toEqual([
      { name: "A School", paidCents: 25000, owedCents: 0 },
      { name: "B School", paidCents: 10000, owedCents: 20000 },
    ]);
  });
});

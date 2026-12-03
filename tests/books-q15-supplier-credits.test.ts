import { describe, expect, it, vi } from "vitest";

/* Q15 (built behind a Books Options choice with the accountant's tick; today stays): a supplier credit taken off its bill. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { openBills } from "@/lib/books";
import { addBillCredit, billCreditsOn } from "@/lib/books-bill-credits";

const owed = async (id: number) => (await openBills()).find((b) => b.id === id)!.balanceCents;

describe("Q15: supplier credits on bills", () => {
  it("off to start, and on needs the accountant's tick; nothing changes on the bills", async () => {
    const [b] = await db.insert(schema.bookBills).values({ vendor: "Tent Co", amountCents: 50000, billDate: "2026-11-20", dueDate: "2026-12-20" }).returning();
    expect(await billCreditsOn()).toBe(false);
    await expect(addBillCredit({ billId: b.id, cents: 1000, date: "2026-12-01", note: "", userId: null })).rejects.toThrow(/off/);
    await saveSetting("booksSupplierCredits", "on");
    expect(await billCreditsOn()).toBe(false);
    expect(await owed(b.id)).toBe(50000);
  });

  it("on: the credit lowers what is still owed (not more than owed, not in a locked month, not on a void bill), logged, no money moves", async () => {
    await saveSetting("booksOptionsAccountantOk", "booksSupplierCredits");
    const [b] = await db.select().from(schema.bookBills);
    await addBillCredit({ billId: b.id, cents: 7500, date: "2026-12-01", note: "Torn side panel", userId: null });
    expect(await owed(b.id)).toBe(42500);
    expect((await openBills("2026-11-30")).find((x) => x.id === b.id)!.balanceCents).toBe(50000); // dated Dec 1
    await expect(addBillCredit({ billId: b.id, cents: 50000, date: "2026-12-01", note: "", userId: null })).rejects.toThrow(/more than the 425.00/);
    await db.insert(schema.bookLocks).values({ month: "2026-10", status: "locked" } as never);
    await expect(addBillCredit({ billId: b.id, cents: 100, date: "2026-10-05", note: "", userId: null })).rejects.toThrow(/locked/);
    expect(await db.select().from(schema.bookEntries)).toHaveLength(0);
    expect((await db.select().from(schema.auditLog)).map((a) => a.action)).toContain("books.bill_credit_added");
    const [v] = await db.insert(schema.bookBills).values({ vendor: "Void Co", amountCents: 100, billDate: "2026-11-20", dueDate: "2026-12-20", status: "void" }).returning();
    await expect(addBillCredit({ billId: v.id, cents: 50, date: "2026-12-01", note: "", userId: null })).rejects.toThrow(/voided/);
  });
});

import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-30, P2-35 (Dec 3, 2026): sales tax pre-filing checklist and the $0 return note; off to start. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { noSalesNote, preFilingChecklist, taxChecklistOn } from "@/lib/books-tax-checklist";

describe("Books Spec P2-30, P2-35: before filing sales tax", () => {
  it("off to start", async () => {
    expect(await taxChecklistOn()).toBe(false);
    await saveSetting("booksTaxChecklist", "on");
    expect(await taxChecklistOn()).toBe(true);
  });
  it("an empty quarter: nothing to fix, three months not locked", async () => {
    const c = await preFilingChecklist("2026-06-01", "2026-08-31");
    expect(c.filter((x) => !x.ok)).toEqual([]);
    expect(c.find((x) => x.key === "locks")!.count).toBe(3);
  });
  it("lists bank lines waiting and refunds; locked months drop off", async () => {
    await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: "2026-07-10", description: "X", amountCents: 100 });
    await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: "2026-09-10", description: "outside", amountCents: 100 });
    await db.insert(schema.bookEntries).values({ entryDate: "2026-07-11", kind: "refund", amountCents: 500 } as never);
    await db.insert(schema.bookLocks).values({ month: "2026-06" });
    const c = await preFilingChecklist("2026-06-01", "2026-08-31");
    expect(c.find((x) => x.key === "bank")).toMatchObject({ count: 1, ok: false });
    expect(c.find((x) => x.key === "refunds")).toMatchObject({ count: 1, ok: true });
    expect(c.find((x) => x.key === "locks")!.count).toBe(2);
  });
  it("a period with no sales still needs a $0 return", () => {
    expect(noSalesNote(0, 0, 0)).toMatch(/still due.*\$0 return/);
    expect(noSalesNote(100, 0, 8)).toBeNull();
    expect(noSalesNote(0, 100, 0)).toBeNull();
  });
});

import { describe, expect, it, vi } from "vitest";

/* Books Spec P1-13 (Dec 3, 2026): month close checklist; off to start; "block" stops a lock while items are open. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner", name: "Owner", phone: "" }) }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { assertCanClose, closeChecklist, closeChecklistMode } from "@/lib/books-close-checklist";

describe("Books Spec P1-13: month close checklist", () => {
  it("off to start: locking is never stopped", async () => {
    expect(await closeChecklistMode()).toBe("");
    await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: "2026-10-15", description: "DEPOSIT", amountCents: 5000 });
    await expect(assertCanClose("2026-10")).resolves.toBeUndefined();
  });
  it("lists what is open for the month", async () => {
    await db.insert(schema.bookBills).values({ vendor: "Fuel Co", billDate: "2026-10-01", dueDate: "2026-10-20", amountCents: 3000 } as never);
    const c = await closeChecklist("2026-10");
    expect(c.find((i) => i.key === "bank")).toMatchObject({ count: 1, cents: 5000, open: true });
    expect(c.find((i) => i.key === "bills")).toMatchObject({ count: 1, cents: 3000, open: true });
    expect(c.find((i) => i.key === "invoices")!.open).toBe(false);
    expect((await closeChecklist("2026-09")).every((i) => !i.open)).toBe(true);
  });
  it("block: the lock is refused while items are open", async () => {
    await saveSetting("booksCloseChecklist", "block");
    await expect(assertCanClose("2026-10")).rejects.toThrow(/Not locked: Bank and card lines not matched or ignored \(1\); Bills due by month end and not paid \(1\)/);
    await expect(assertCanClose("2026-09")).resolves.toBeUndefined();
    const { lockMonthAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const f = new FormData();
    f.set("month", "2026-10");
    await expect(lockMonthAction(f)).rejects.toThrow(/REDIRECT .*Not\+locked|REDIRECT .*Not%20locked|REDIRECT/);
    expect(await db.select().from(schema.bookLocks)).toEqual([]);
  });
});

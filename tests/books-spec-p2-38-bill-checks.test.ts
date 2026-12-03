import { describe, expect, it, vi } from "vitest";

/* Books Spec P2-38 to P2-40 (Dec 3, 2026): duplicate bill check and the Owner's OK on large bills; off to start. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
const me = { userId: null as number | null, role: "owner", name: "Owner", phone: "" };
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => me, requireOwner: async () => me, requireStaff: async () => me }));

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { approveBill, assertBillPayable, assertNotDuplicate, billsWaiting, findDuplicateBill, needsApproval } from "@/lib/books-bill-checks";

const bill = async (vendor: string, amountCents: number, billDate: string, status = "open") =>
  (await db.insert(schema.bookBills).values({ vendor, amountCents, billDate, dueDate: billDate, status }).returning())[0];

describe("Books Spec P2-38: duplicate bill check", () => {
  it("off to start: nothing stops", async () => {
    await bill("Fuel Co", 5000, "2026-11-02");
    await expect(assertNotDuplicate("fuel co", 5000, "2026-11-04", false)).resolves.toBeUndefined();
  });
  it("warn: same vendor (any case) and amount within 7 days stops, unless ticked; voided bills do not count", async () => {
    await saveSetting("booksDuplicateBills", "warn");
    await expect(assertNotDuplicate(" FUEL  co ", 5000, "2026-11-08", false)).rejects.toThrow(/looks like bill number \d+ \(Fuel Co, 50\.00, 2026-11-02\)/);
    await expect(assertNotDuplicate("Fuel Co", 5000, "2026-11-08", true)).resolves.toBeUndefined();
    await expect(assertNotDuplicate("Fuel Co", 5000, "2026-11-12", false)).resolves.toBeUndefined();
    await expect(assertNotDuplicate("Fuel Co", 5001, "2026-11-03", false)).resolves.toBeUndefined();
    await bill("Rent LLC", 90000, "2026-11-01", "void");
    expect(await findDuplicateBill("Rent LLC", 90000, "2026-11-01")).toBeNull();
  });
});

describe("Books Spec P2-39, P2-40: the Owner's OK on large bills", () => {
  it("empty to start: no approval step", async () => {
    const b = await bill("Big Vendor", 100000, "2026-11-05");
    expect(await needsApproval(b)).toBe(false);
    expect(await billsWaiting()).toEqual([]);
  });
  it("with an amount: a bill at or above it waits; only the Owner approves, once; then it can be paid", async () => {
    await saveSetting("booksBillApprovalOver", "500.00");
    const [b] = await db.select().from(schema.bookBills).where((await import("drizzle-orm")).eq(schema.bookBills.vendor, "Big Vendor"));
    const small = await bill("Small", 49999, "2026-11-05");
    expect(await needsApproval(small)).toBe(false);
    await expect(assertBillPayable(b)).rejects.toThrow(/needs the Owner's OK/);
    const w = await billsWaiting();
    expect(w.map((x) => x.bill.id)).toEqual([b.id]);
    expect(w[0].earlierCount).toBe(0);
    await expect(approveBill(b.id, { role: "manager", userId: 7 })).rejects.toThrow(/Only the Owner/);
    await approveBill(b.id, { role: "owner", userId: null });
    await expect(approveBill(b.id, { role: "owner", userId: null })).rejects.toThrow(/already approved/);
    await expect(assertBillPayable(b)).resolves.toBeUndefined();
    expect(await billsWaiting()).toEqual([]);
  });
  it("the pay action refuses a bill waiting for the OK", async () => {
    const b = await bill("Another", 70000, "2026-11-06");
    const { payBillAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    const f = new FormData();
    f.set("billId", String(b.id));
    f.set("amount", "700");
    f.set("date", "2026-11-07");
    f.set("method", "check");
    await expect(payBillAction(f)).rejects.toThrow(/needs the Owner/);
    expect((await db.select().from(schema.bookEntries)).length).toBe(0);
  });
});

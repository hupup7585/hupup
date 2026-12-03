import { describe, expect, it, vi } from "vitest";

/*
 * Books Spec (Abraham, Dec 3, 2026), 4.3 (P1-27 to P1-32): reconcile a bank or card account to its statement. Off to
 * start. Beginning plus the statement lines must equal ending; lines still waiting block it; an adjustment needs the
 * Owner and a note; the record is kept for good; reopening is Owner only with a reason.
 */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as R from "@/lib/books-reconcile";
import { saveSetting } from "@/lib/settings";
import { BOOKS_OPTIONS } from "@/lib/books-options";

const owner = { role: "owner", userId: 1 };
const keeper = { role: "bookkeeper", userId: 2 };

async function line(date: string, cents: number, status = "matched", ids: number[] = []) {
  const [l] = await db.insert(schema.bookBankLines).values({ account: "bank", lineDate: date, description: `Line ${cents}`, amountCents: cents, status, matchedEntryIds: ids }).returning();
  return l;
}

describe("Books Spec 4.3: statement reconciliation", () => {
  it("Off to start", async () => {
    expect(BOOKS_OPTIONS.find((x) => x.key === "booksReconciliation")!.choices!.map((c) => c.value)).toEqual(["", "on"]);
    expect(await R.reconcileOn()).toBe(false);
    await expect(R.completeReconciliation({ account: "bank", from: "2026-11-01", to: "2026-11-30", beginningCents: 0, endingCents: 0 }, owner)).rejects.toThrow("off");
  });

  it("a zero difference with every line matched is reconciled, and the record is kept", async () => {
    await saveSetting("booksReconciliation", "on");
    const [e] = await db.insert(schema.bookEntries).values({ entryDate: "2026-11-05", kind: "income", category: "Bookings", amountCents: 50000, method: "check" }).returning();
    const [e2] = await db.insert(schema.bookEntries).values({ entryDate: "2026-11-20", kind: "income", category: "Bookings", amountCents: 7000, method: "zelle" }).returning();
    await db.insert(schema.bookEntries).values({ entryDate: "2026-11-21", kind: "income", category: "Bookings", amountCents: 9000, method: "cash" });
    await line("2026-11-06", 50000, "matched", [e.id]);
    await line("2026-11-10", -1200, "ignored");
    const v = await R.reconcileView("bank", "2026-11-01", "2026-11-30", 100000, 148800);
    expect(v).toMatchObject({ linesCents: 48800, differenceCents: 0 });
    expect(v.waiting).toEqual([]);
    // the zelle entry is in the books but on no statement yet; cash is left out
    expect(v.uncleared.map((x) => x.id)).toEqual([e2.id]);
    const r = await R.completeReconciliation({ account: "bank", from: "2026-11-01", to: "2026-11-30", beginningCents: 100000, endingCents: 148800 }, keeper);
    expect(r).toMatchObject({ status: "completed", differenceCents: 0, adjustmentCents: 0, completedBy: 2 });
    expect(r.snapshot.lines.map((l) => l.cents)).toEqual([50000, -1200]);
    expect(r.snapshot.uncleared.map((x) => x.id)).toEqual([e2.id]);
    // the same dates cannot be reconciled twice
    await expect(R.completeReconciliation({ account: "bank", from: "2026-11-15", to: "2026-12-05", beginningCents: 0, endingCents: 0 }, owner)).rejects.toThrow("already in a completed reconciliation");
    expect((await R.reconciledLineIds(r.snapshot.lines.map((l) => l.id))).size).toBe(2);
  });

  it("a difference or a line still waiting: refused for staff; the Owner may approve an adjustment with a note", async () => {
    await line("2026-10-03", 2500, "unmatched");
    await expect(R.completeReconciliation({ account: "bank", from: "2026-10-01", to: "2026-10-31", beginningCents: 0, endingCents: 2500 }, keeper)).rejects.toThrow("1 statement line is still waiting");
    await expect(R.completeReconciliation({ account: "bank", from: "2026-10-01", to: "2026-10-31", beginningCents: 0, endingCents: 2600 }, owner)).rejects.toThrow("Write why");
    const r = await R.completeReconciliation({ account: "bank", from: "2026-10-01", to: "2026-10-31", beginningCents: 0, endingCents: 2600, adjustmentNote: "Bank fee not on the file" }, owner);
    expect(r).toMatchObject({ differenceCents: 100, adjustmentCents: 100, adjustmentNote: "Bank fee not on the file" });
  });

  it("reopen: Owner only, with a reason; the record stays", async () => {
    const [r] = await R.listReconciliations();
    await expect(R.reopenReconciliation(r.id, "x", keeper)).rejects.toThrow("Only the Owner");
    await expect(R.reopenReconciliation(r.id, " ", owner)).rejects.toThrow("Write why");
    const o = await R.reopenReconciliation(r.id, "Bank corrected a line", owner);
    expect(o).toMatchObject({ status: "reopened", reopenReason: "Bank corrected a line" });
    expect((await R.reconciliationById(r.id))!.snapshot.lines.length).toBeGreaterThan(0);
    const audit = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "book_reconciliation"));
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["books.reconciliation_completed", "books.reconciliation_reopened"]));
  });

  it("checks the dates", async () => {
    await expect(R.reconcileView("bank", "2026-12-31", "2026-12-01", 0, 0)).rejects.toThrow("dates");
  });
});

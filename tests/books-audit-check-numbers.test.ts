import { describe, expect, it, vi } from "vitest";

/* Books deep audit (Dec 3, 2026; rule R2): the duplicate windows (7 days for bills and invoices, 2 for payments) and the
   unusual expense rule (3 times, 100.00) are Books Options fields; empty keeps today's numbers. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { db, schema } from "@/lib/db";
import { saveSetting } from "@/lib/settings";
import { booksCheck } from "@/lib/books-health";
import { findDuplicateBill } from "@/lib/books-bill-checks";
import { parseUnusualExpense } from "@/lib/books-list-parse";
import { BOOKS_OPTIONS } from "@/lib/books-options";

const kinds = async () => (await booksCheck("2026-12-03")).map((h) => h.kind).sort();

describe("Books audit: the Books Check numbers", () => {
  it("the unusual expense rule parses; empty is 3 times, 100.00", () => {
    expect(parseUnusualExpense("")).toEqual({ times: 3, minCents: 10000, error: null });
    expect(parseUnusualExpense("2 times, $50")).toEqual({ times: 2, minCents: 5000, error: null });
    expect(parseUnusualExpense("1 time, 5").error).toMatch(/3 times, 100.00/);
    expect(parseUnusualExpense("three").error).toBeTruthy();
    for (const k of ["booksDuplicateDays", "booksDuplicatePayDays", "booksUnusualExpense"]) expect(BOOKS_OPTIONS.find((o) => o.key === k)!.text!.check!("")).toBeNull();
    expect(BOOKS_OPTIONS.find((o) => o.key === "booksDuplicateDays")!.text!.check!("61")).toBeTruthy();
  });

  it("bills 10 days apart: not a duplicate at 7 (today), a duplicate at 14", async () => {
    await db.insert(schema.bookBills).values([
      { vendor: "Fuel Co", amountCents: 30000, billDate: "2026-11-01", dueDate: "2026-11-30" },
      { vendor: "fuel co", amountCents: 30000, billDate: "2026-11-11", dueDate: "2026-12-10" },
    ] as never);
    expect(await findDuplicateBill("Fuel Co", 30000, "2026-11-11")).toMatchObject({ billDate: "2026-11-11" });
    expect(await findDuplicateBill("Fuel Co", 30000, "2026-11-22")).toBeNull();
    expect(await kinds()).not.toContain("duplicate_bill");
    await saveSetting("booksDuplicateDays", "14");
    expect(await findDuplicateBill("Fuel Co", 30000, "2026-11-22")).not.toBeNull();
    expect(await kinds()).toContain("duplicate_bill");
  });

  it("payments 4 days apart: listed only with a wider window; unusual expense follows the rule", async () => {
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-11-01", kind: "income", party: "Cohen", amountCents: 5000 },
      { entryDate: "2026-11-05", kind: "income", party: "cohen", amountCents: 5000 },
      ...["2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01"].map((d) => ({ entryDate: d, kind: "expense", category: "Fuel", amountCents: 4000 })),
      { entryDate: "2026-11-20", kind: "expense", category: "Fuel", amountCents: 9000 },
    ] as never);
    expect(await kinds()).not.toContain("duplicate_payment");
    expect(await kinds()).not.toContain("unusual_expense");
    await saveSetting("booksDuplicatePayDays", "5");
    await saveSetting("booksUnusualExpense", "2 times, 50.00");
    const h = await booksCheck("2026-12-03");
    expect(h.map((x) => x.kind)).toContain("duplicate_payment");
    expect(h.find((x) => x.kind === "unusual_expense")?.label).toMatch(/over 2 times the usual/);
  });
});

/* Books deep audit (Dec 3, 2026): the Upload a Statement card said "within 5 days" even when the Numbers card set
   another match window; it now shows the number the matcher uses. */
describe("Books audit: the statement card shows the match window in use", () => {
  it("reads bankMatchDays, not a fixed 5", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/app/admin/(app)/bookkeeping/page.tsx", "utf8");
    const card = src.slice(src.indexOf('<Card title="Upload a Statement"'), src.indexOf('<Card title="Upload a Statement"') + 400);
    expect(card).toContain("within ${matchDays}");
    expect(card).not.toContain("within 5 days");
  });
});

/* Books audit (Dec 3, 2026; from Main's data dictionary): book_entries.order_id has no foreign key on purpose (the ledger
   is never cascaded away). The Books Check lists an entry whose booking is not in the bookings any more; nothing changes. */
describe("Books audit: ledger entry for a booking that no longer exists", () => {
  it("is listed with the booking number; an entry for a real booking is not", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "PHONE", eventDate: "2026-11-10", pickupDate: "2026-11-11", subtotalCents: 1000, totalCents: 1000, paidCents: 1000 }).returning();
    await db.insert(schema.bookEntries).values([
      { entryDate: "2026-11-10", kind: "income", party: "Real", amountCents: 1000, orderId: o.id },
      { entryDate: "2026-11-12", kind: "income", party: "Gone", amountCents: 777, orderId: 987654 },
    ] as never);
    const before = await db.select().from(schema.bookEntries);
    const gone = (await booksCheck("2026-12-03")).filter((h) => h.kind === "missing_booking");
    const { orderNumber } = await import("@/lib/order-number");
    expect(gone).toHaveLength(1);
    expect(gone[0].label).toContain(`booking ${orderNumber(987654)}`);
    expect(await db.select().from(schema.bookEntries)).toEqual(before);
  });
});

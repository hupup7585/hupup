import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 29 08:58 D3 (correction of a booking payment), D4 (statement), D5 (balance sheet as of a past date). Each test failed before the fix. In-memory database with the real migrations. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { addEntry, recordBookingPayment, reverseEntry } from "@/lib/books";
import { balanceSheet, salesTaxSummary } from "@/lib/books-reports";
import { createDoc, docDetail, docFromBooking, issueDoc, statement } from "@/lib/invoices";

async function order(total: number, tax = 0) {
  const [c] = await db.insert(schema.customers).values({ phone: `+1845777${String(Math.floor(Math.random() * 9000) + 1000)}`, name: "Mrs. Gold" }).returning();
  const [o] = await db
    .insert(schema.orders)
    .values({ status: "CONFIRMED", channel: "PHONE", customerId: c.id, eventDate: "2026-12-06", pickupDate: "2026-12-07", subtotalCents: total - tax, deliveryFeeCents: 0, taxCents: tax, totalCents: total, deliveryAddress: "5 Main St, Monroe" })
    .returning();
  return o;
}

describe("D-admin: corrections of booking payments are ignored by the next booking payment", () => {
  it("a duplicate deposit reversed in Books turns the customer's real balance payment into a 'tip'", async () => {
    const o = await order(50000);
    // the same $200 deposit booked twice (e.g. U5: by hand as card and by Sola's notice, two references)
    await recordBookingPayment(o.id, 20000, "sola", "1111", "2026-11-20");
    await recordBookingPayment(o.id, 20000, "sola", "2222", "2026-11-20");
    const [dup] = await db.select().from(schema.bookEntries).where(and(eq(schema.bookEntries.orderId, o.id), eq(schema.bookEntries.ref, "2222")));
    // the Owner corrects the duplicate the only way Books allows: a correction entry
    await reverseEntry(dup.id, "booked twice", 1, "2026-11-21");
    // the customer then pays the real $300 balance
    await recordBookingPayment(o.id, 30000, "sola", "3333", "2026-11-22");
    const [bal] = await db.select().from(schema.bookEntries).where(and(eq(schema.bookEntries.orderId, o.id), eq(schema.bookEntries.ref, "3333")));
    // expected: $300 rental, $0 tip. Actual: only $100 counted to the booking, $200 booked as a tip
    expect({ rental: bal.rentalCents, tip: bal.tipCents }).toEqual({ rental: 30000, tip: 0 });
  });

  it("a reversed (wrong) full payment makes the real payment an 'Overpayment (refund due)' and drops it from sales tax", async () => {
    const o = await order(10800, 800);
    await recordBookingPayment(o.id, 10800, "sola", "4444", "2026-11-20");
    const [first] = await db.select().from(schema.bookEntries).where(and(eq(schema.bookEntries.orderId, o.id), eq(schema.bookEntries.ref, "4444")));
    await reverseEntry(first.id, "charge was declined, booked by mistake", 1, "2026-11-21");
    await recordBookingPayment(o.id, 10800, "sola", "5555", "2026-11-22");
    const [real] = await db.select().from(schema.bookEntries).where(and(eq(schema.bookEntries.orderId, o.id), eq(schema.bookEntries.ref, "5555")));
    expect(real.category).toBe("Bookings"); // before the fix: "Overpayment (refund due)"
    const tax = await salesTaxSummary("2026-11-20", "2026-11-22");
    expect(tax.taxCents).toBe(800); // before the fix: 0 (the one real sale's $8 tax is not reported)
  });
});

describe("D-admin: customer statement leaves out a booking's own payments (S48 / U1 rule)", () => {
  it("a paid booking's invoice shows the whole total owed on the statement", async () => {
    const o = await order(25000);
    const [c] = await db.select().from(schema.customers).where(eq(schema.customers.id, o.customerId!));
    await db.update(schema.customers).set({ name: "Statement Test" }).where(eq(schema.customers.id, c.id));
    await recordBookingPayment(o.id, 25000, "sola", "6666", "2026-11-20");
    const inv = await docFromBooking(o.id, "invoice", 1);
    await issueDoc(inv.id, 1);
    expect((await docDetail(inv.id))!.balanceCents).toBe(0); // the invoice page: paid
    const st = await statement("Statement Test");
    expect(st.at(-1)!.balanceCents).toBe(0); // before the fix: 25000 owed
  });
});

describe("D-admin: balance sheet 'as of' a past date", () => {
  it("counts an invoice issued after that date as money customers owed then", async () => {
    const before = (await balanceSheet("2026-01-31")).ar;
    const inv = await createDoc({ kind: "invoice", customerName: "Later School", issueDate: "2026-11-25", lines: [{ description: "Laser tag", qty: 1, unitCents: 70000 }], issue: true }, 1);
    expect(inv.status).toBe("open");
    const after = (await balanceSheet("2026-01-31")).ar;
    expect(after - before).toBe(0); // before the fix: 70000 (a November invoice in the January 31 balance sheet)
  });

  it("an invoice paid after the as-of date shows as already paid", async () => {
    const inv = await createDoc({ kind: "invoice", customerName: "Paid Later", issueDate: "2026-01-10", lines: [{ description: "Bouncer", qty: 1, unitCents: 40000 }], issue: true }, 1);
    const ar0 = (await balanceSheet("2026-01-31")).ar;
    await addEntry({ entryDate: "2026-11-25", kind: "income", amountCents: 40000, method: "zelle", invoiceId: inv.id }, 1);
    const ar1 = (await balanceSheet("2026-01-31")).ar;
    expect(ar0 - ar1).toBe(0); // before the fix: 40000 (a November payment lowers the January 31 receivable)
  });
});

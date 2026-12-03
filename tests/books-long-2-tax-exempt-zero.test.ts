import { describe, expect, it, vi } from "vitest";

/* LONG LIST item 2 (Dec 3, 2026): a tax exempt order has $0 sales tax in every book, report and sales tax total. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${decodeURIComponent(u)}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), currentStaff: async () => ({ userId: null, role: "owner" }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import * as B from "@/lib/books";

const call = async (fn: (f: FormData) => Promise<unknown>, o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  try {
    await fn(f);
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};

describe("tax exempt orders: $0 tax in the books", () => {
  it("a payment on an exempt order whose tax was not yet cleared books no tax", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-05-10", pickupDate: "2027-05-11", subtotalCents: 10000, taxCents: 813, totalCents: 10813, paidCents: 0, refundedCents: 0, taxExempt: true }).returning();
    await B.recordBookingPayment(o.id, 10813, "cash", null, "2027-05-01");
    const [e] = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id));
    expect(e).toMatchObject({ taxCents: 0, taxExempt: true });
  });
  it("a payment taken before the order was marked exempt: P&L, sales tax, balance sheet and QuickBooks show $0 tax", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-06-10", pickupDate: "2027-06-11", subtotalCents: 10000, taxCents: 813, totalCents: 10813, paidCents: 0, refundedCents: 0 }).returning();
    await B.recordBookingPayment(o.id, 10813, "cash", null, "2027-06-01");
    const [saved] = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id));
    expect(saved.taxCents).toBe(813);
    await db.update(schema.orders).set({ taxExempt: true }).where(eq(schema.orders.id, o.id));
    const R = await import("@/lib/books-reports");
    const entries = await R.entriesBetween("2027-06-01", "2027-06-30");
    const mine = entries.find((e) => e.id === saved.id)!;
    expect(mine).toMatchObject({ taxCents: 0, taxExempt: true, amountCents: 10813 });
    expect(mine.rentalCents).toBe(saved.rentalCents + 813);
    const [row] = R.pnl(entries.filter((e) => e.orderId === o.id), "month");
    expect(row.taxCollected).toBe(0);
    expect(row.totalIncome).toBe(10813);
    const s = await R.salesTaxSummary("2027-06-01", "2027-06-30");
    expect(s.taxCents).toBe(0);
    expect(s.exemptCents).toBe(10813);
    // the saved entry itself is not changed
    expect((await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.id, saved.id)))[0].taxCents).toBe(813);
  });
  it("a sale entered by hand as tax exempt with tax is refused", async () => {
    const { addEntryAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    expect(await call(addEntryAction, { kind: "income", date: "2027-07-01", amount: "100", tax: "8.13", taxExempt: "on", method: "cash" })).toContain("A tax exempt sale has no sales tax.");
    expect(await call(addEntryAction, { kind: "income", date: "2027-07-01", amount: "100", taxExempt: "on", method: "cash" })).toContain("Saved entry number");
  });
});

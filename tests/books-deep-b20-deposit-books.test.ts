import { describe, expect, it, vi } from "vitest";

/* Books deep check B-20 (Dec 3, 2026), the Books part: a deposit payment is booked with its share of the sales tax, the
   second payment books the rest, and the tax equals the paid-in-full case; with "Deposits in the Books" set (and
   deposits on), the deposit is in its own Deposit category; Overview shows the balances due this week. Off = today. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { recordBookingPayment } from "@/lib/books";
import { saveSetting } from "@/lib/settings";
import { balancesDueThisWeek } from "@/lib/books-reports";

const order = async (eventDate = "2027-06-10") => (await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate, pickupDate: eventDate, subtotalCents: 20_000, taxCents: 1_625, totalCents: 21_625, paidCents: 0, deliveryAddress: "1 Main St, Monroe, NY 10950" }).returning())[0];
const entries = async (id: number) => (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id))).map((e) => [e.category, e.amountCents, e.taxCents]);

describe("deposits in the books", () => {
  it("off (today): Bookings; half then the rest books the same tax as paying in full", async () => {
    const full = await order();
    await recordBookingPayment(full.id, 21_625, "cash", "f1", "2027-06-01");
    const half = await order();
    await recordBookingPayment(half.id, 10_813, "cash", "h1", "2027-06-01");
    await recordBookingPayment(half.id, 10_812, "cash", "h2", "2027-06-09");
    const h = await entries(half.id);
    expect(h.map((x) => x[0])).toEqual(["Bookings", "Bookings"]);
    expect(h.reduce((t, x) => t + Number(x[2]), 0)).toBe((await entries(full.id))[0][2]);
    expect(await balancesDueThisWeek("2027-06-05")).toBeNull();
  });

  it("on: the deposit in its own category, the rest in Bookings; Overview balances due this week", async () => {
    await saveSetting("depositOn", "yes");
    await saveSetting("depositBalanceDaysBefore", "2");
    await saveSetting("booksDepositCategory", "deposit");
    const o = await order("2027-06-10");
    await recordBookingPayment(o.id, 10_813, "cash", "d1", "2027-06-01");
    await db.update(schema.orders).set({ paidCents: 10_813 }).where(eq(schema.orders.id, o.id));
    const due = await balancesDueThisWeek("2027-06-05");
    expect(due?.rows.find((r) => r.orderId === o.id)).toMatchObject({ dueDate: "2027-06-08", dueCents: 10_812 });
    expect((await balancesDueThisWeek("2027-05-20"))?.rows.find((r) => r.orderId === o.id)).toBeUndefined();
    await recordBookingPayment(o.id, 10_812, "cash", "d2", "2027-06-08");
    const e = await entries(o.id);
    expect(e.map((x) => x[0])).toEqual(["Deposit", "Bookings"]);
    expect(e.reduce((t, x) => t + Number(x[2]), 0)).toBe(1_625);
  });
});

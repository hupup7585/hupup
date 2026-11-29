import { describe, expect, it, vi } from "vitest";

/* 18:00 re-check R5: a multi-day payment that stopped halfway is finished by Sola's repeat notice without booking a day's
   earlier money again, and the day that never got its share gets it. In-memory database. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendEmail: async () => ({ sent: true }), sendSms: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { markGroupPaid } from "@/lib/orders";
import { recordBookingPayment } from "@/lib/books";

const income = async (id: number) => (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, id))).filter((b) => b.kind === "income").reduce((n, b) => n + b.amountCents, 0);
const get = async (id: number) => (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];

describe("multi-day resume books each payment once (R5)", () => {
  it("day A: its earlier $50 stays booked once and this payment's $100 is added; day B gets its $50", async () => {
    const old = new Date(Date.now() - 5 * 60_000);
    const [a] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-03-15", pickupDate: "2027-03-16", subtotalCents: 15000, totalCents: 15000, paidCents: 0, holdExpiresAt: new Date(Date.now() + 600_000) })
      .returning();
    await db.update(schema.orders).set({ paymentGroupId: a.id }).where(eq(schema.orders.id, a.id));
    const [b] = await db
      .insert(schema.orders)
      .values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate: "2027-03-16", pickupDate: "2027-03-17", subtotalCents: 5000, totalCents: 5000, paidCents: 0, paymentGroupId: a.id, holdExpiresAt: new Date(Date.now() + 600_000) })
      .returning();
    // an earlier $50 on day A, booked
    await recordBookingPayment(a.id, 5000, "cash", "OLD1");
    // the new $150 payment stopped halfway: $100 saved on day A under its reference, nothing booked, day B untouched
    await db.update(schema.orders).set({ paidCents: 15000, solaRefNum: "NEW1", paymentMethod: "sola", updatedAt: old }).where(eq(schema.orders.id, a.id));
    expect(await income(a.id)).toBe(5000);

    await markGroupPaid(a.id, 15000, "sola", "NEW1");

    expect(await income(a.id)).toBe(15000); // $50 + $100, never $50 + $150
    expect([(await get(a.id)).status, (await get(a.id)).paidCents]).toEqual(["CONFIRMED", 15000]);
    const db2 = await get(b.id);
    expect([db2.paidCents, db2.status]).toEqual([5000, "CONFIRMED"]);
    expect(await income(b.id)).toBe(5000);
  });
});

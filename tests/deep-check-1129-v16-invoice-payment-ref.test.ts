import { describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V16 (T10 group half): a payment recorded on a booking's invoice (the T7 path)
   wrote its own way ("check") and reference ("invoice-...") over the order's card payment, so on a payment-group day the
   Refund box disappeared, or with "sola" Sola was asked to refund a reference that does not exist. The refund now goes
   to the latest card payment booked for the day (or its group's first day). */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { paymentRef } from "@/lib/refunds";

const order = async (v: Partial<typeof schema.orders.$inferInsert> = {}) => (await db.insert(schema.orders).values({ eventDate: "2027-01-11", pickupDate: "2027-01-12", channel: "PHONE", status: "CONFIRMED", subtotalCents: 10000, ...v }).returning())[0];

describe("V16 refund reference after a payment on the invoice", () => {
  it("group day paid by Sola, then a check on its invoice: refund still goes to the Sola charge", async () => {
    const lead = await order({ paidCents: 20000, totalCents: 20000, paymentMethod: "sola", solaRefNum: "7001" });
    await db.update(schema.orders).set({ paymentGroupId: lead.id }).where(eq(schema.orders.id, lead.id));
    const day2 = await order({ paidCents: 15000, totalCents: 15000, paymentGroupId: lead.id, paymentMethod: "check", solaRefNum: `invoice-9-abc` });
    await db.insert(schema.bookEntries).values({ entryDate: "2027-01-10", kind: "income", category: "Bookings", amountCents: 10000, method: "sola", orderId: lead.id, ref: "7001", source: "auto" });
    await db.insert(schema.bookEntries).values({ entryDate: "2027-01-10", kind: "income", category: "Bookings", amountCents: 5000, method: "check", orderId: day2.id, ref: "invoice-9-abc", source: "auto" });
    const [o] = await db.select().from(schema.orders).where(eq(schema.orders.id, day2.id));
    expect(await paymentRef(o)).toEqual({ provider: "sola", ref: "7001" });
    // with the way "sola" and the invoice reference: never the invoice reference
    expect(await paymentRef({ ...o, paymentMethod: "sola" })).toEqual({ provider: "sola", ref: "7001" });
  });
  it("paid only by check: no card refund", async () => {
    const o = await order({ paidCents: 5000, totalCents: 5000, paymentMethod: "check" });
    await db.insert(schema.bookEntries).values({ entryDate: "2027-01-10", kind: "income", category: "Bookings", amountCents: 5000, method: "check", orderId: o.id, ref: null, source: "auto" });
    expect(await paymentRef(o)).toBeNull();
  });
});

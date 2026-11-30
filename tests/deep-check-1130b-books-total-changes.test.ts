import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET (round 2, money paths run end to end).
 * B41: a payment made after the order's total changed (a service added, Tax exempt ticked) was split from a share of the
 *      new total, so a $100 fee with no tax booked $4.24 of tax and the order's books came to 1399 tax for 975.
 * B42: Tax exempt ticked after payment, then the tax refunded: the refund was booked as an overpayment with no tax, so
 *      the sales tax report still showed the tax as collected. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { markPaid } from "@/lib/orders";
import { addService } from "@/lib/order-services";
import { applyRefund } from "@/lib/refunds";
import { setTaxExempt } from "@/lib/tax-exempt";

const sums = async (orderId: number) => {
  const rows = await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, orderId));
  const s = (k: "taxCents" | "deliveryCents" | "servicesCents") => rows.reduce((t, e) => t + (e.kind === "refund" ? -e[k] : e.kind === "income" ? e[k] : 0), 0);
  return { tax: s("taxCents"), delivery: s("deliveryCents"), services: s("servicesCents") };
};
const order = async (eventDate: string, sub: number, delivery: number, tax: number, address = "5 Main St, Monroe") =>
  (await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "PHONE", eventDate, pickupDate: eventDate, subtotalCents: sub, deliveryFeeCents: delivery, taxCents: tax, totalCents: sub + delivery + tax, deliveryAddress: address }).returning())[0];

describe("deep check 11:58 B41: a payment after the total changed", () => {
  it("paid in full, a $100 fee with no tax added, paid: the books hold exactly the order's tax, delivery and services", async () => {
    const o = await order("2027-03-07", 10000, 2000, 975);
    await markPaid(o.id, 12975, "cash", "b41-1");
    await addService(o.id, { name: "Late pickup fee", amount: "100.00", taxable: false }, null);
    const [after] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(after.totalCents).toBe(22975);
    await markPaid(o.id, 10000, "cash", "b41-2");
    expect(await sums(o.id)).toEqual({ tax: 975, delivery: 2000, services: 10000 });
  });
});

describe("deep check 11:58 B42: Tax exempt after payment, then the tax refunded", () => {
  it("the refund gives the tax back (Refunds, with its tax): tax collected on the order is 0", async () => {
    const o = await order("2027-03-08", 10000, 0, 813, "7 Main St, Goshen NY");
    await markPaid(o.id, 10813, "sola", "b42-1");
    const r = await setTaxExempt(o.id, true, "123456", null);
    expect(r.ok).toBe(true);
    const [now] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    await applyRefund(now, { amountCents: 813, refundId: "b42-ref", provider: "sola", source: "admin", userId: null });
    expect((await sums(o.id)).tax).toBe(0);
    const refunds = (await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.orderId, o.id))).filter((e) => e.kind === "refund");
    expect(refunds.map((e) => [e.category, e.taxCents])).toEqual([["Refunds", 813]]);
  });
});

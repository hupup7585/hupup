import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 11:58 AM ET (round 2), B43: a booking paid, invoiced, then cancelled and fully refunded still
   showed its whole total as owed (money owed to you, the balance sheet, overdue reminders); after Tax exempt and the
   tax refunded, the invoice showed the tax as owed. An invoice made from a booking is owed only what the booking still
   costs. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { markPaid } from "@/lib/orders";
import { applyRefund } from "@/lib/refunds";
import { setTaxExempt } from "@/lib/tax-exempt";
import { docFromBooking, issueDoc } from "@/lib/invoices";
import { balanceSheet, receivablesAging } from "@/lib/books-reports";

const booking = async (eventDate: string, address = "5 Main St, Monroe") => {
  const [c] = await db.insert(schema.categories).values({ name: `Cat ${eventDate}`, sortOrder: 1 }).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: `Castle ${eventDate}`, priceCents: 10000, quantity: 1 }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate, pickupDate: eventDate, subtotalCents: 10000, deliveryFeeCents: 0, taxCents: 813, totalCents: 10813, deliveryAddress: address }).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
  await markPaid(o.id, 10813, "sola", `pay-${o.id}`);
  const inv = await docFromBooking(o.id, "invoice", null);
  await issueDoc(inv.id, null);
  return { o, inv };
};
const owedOn = async (invId: number) => (await receivablesAging("2027-06-01")).find((i) => i.id === invId)?.balanceCents ?? 0;

describe("deep check 11:58 B43", () => {
  it("paid, invoiced, cancelled and fully refunded: nothing owed", async () => {
    const { o, inv } = await booking("2027-04-04");
    await db.update(schema.orders).set({ status: "CANCELLED" }).where(eq(schema.orders.id, o.id));
    const [now] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    await applyRefund(now, { amountCents: 10813, refundId: "b43-full", provider: "sola", source: "admin", userId: null });
    expect(await owedOn(inv.id)).toBe(0);
    expect((await balanceSheet("2027-06-01")).ar).toBe(0);
  });

  it("paid, invoiced, Tax exempt and the tax refunded: nothing owed", async () => {
    const { o, inv } = await booking("2027-04-05", "7 Main St, Goshen NY");
    expect((await setTaxExempt(o.id, true, "123456", null)).ok).toBe(true);
    const [now] = await db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    await applyRefund(now, { amountCents: 813, refundId: "b43-tax", provider: "sola", source: "admin", userId: null });
    expect(await owedOn(inv.id)).toBe(0);
  });

  it("a booking still open and unpaid in part keeps its balance", async () => {
    const [c] = await db.insert(schema.categories).values({ name: "Cat open", sortOrder: 1 }).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: c.id, name: "Castle open", priceCents: 10000, quantity: 1 }).returning();
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", eventDate: "2027-04-06", pickupDate: "2027-04-06", subtotalCents: 10000, deliveryFeeCents: 0, taxCents: 0, totalCents: 10000, deliveryAddress: "1 Main St, Monroe" }).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 10000 });
    const inv = await docFromBooking(o.id, "invoice", null);
    await issueDoc(inv.id, null);
    await markPaid(o.id, 4000, "cash", "b43-part");
    expect(await owedOn(inv.id)).toBe(6000);
  });
});

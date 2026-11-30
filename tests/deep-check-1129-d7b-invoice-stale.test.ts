import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check 08:58 (money), T8 follow-up: a payment recorded ON the booking's invoice (Bookkeeping, T7 path: the entry
   carries the invoice id) makes Send invoice keep that invoice for good. $220 invoice, $220 check recorded on it,
   then a $50 service is added (booking total $270, $50 owed): Send invoice emails the old $220 invoice, "Paid",
   balance $0. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { sendOrderInvoice } from "@/lib/invoice-send";
import { docDetail } from "@/lib/invoices";

const TUESDAY = new Date("2027-01-19T17:00:00Z");
beforeAll(async () => {
  process.env.AUTH_SECRET ||= "test-secret-for-invoice-links-1234567890";
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("invoiceEmailOn", true);
});

describe("tmp dc0858 money: invoice paid on itself, then the booking changes", () => {
  it("Send invoice shows the new total and the $50 still owed", async () => {
    const [c] = await db.insert(schema.customers).values({ name: "Leah", phone: "+18455550111", email: "leah@example.com" }).returning();
    const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloon" } as never).returning();
    const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 2 } as never).returning();
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", customerId: c.id, eventDate: "2027-02-12", pickupDate: "2027-02-13", subtotalCents: 20000, totalCents: 22000, deliveryFeeCents: 2000, taxCents: 0, paidCents: 0, holdExpiresAt: new Date(Date.now() + 3600_000) } as never).returning();
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    const a = await sendOrderInvoice(o.id, null, TUESDAY);
    // the customer's $220 check recorded on that invoice (payInvoiceAction -> markPaid with book.invoiceId)
    const { markPaid } = await import("@/lib/orders");
    await markPaid(o.id, 22000, "check", `invoice-${a.invoiceId}-x1`, { bookDate: "2027-01-19", book: { invoiceId: a.invoiceId } });
    // a $50 service is added afterwards
    await db.insert(schema.orderServices).values({ orderId: o.id, name: "Late pickup", amountCents: 5000 } as never);
    await db.update(schema.orders).set({ totalCents: 27000 }).where(eq(schema.orders.id, o.id));
    const b = await sendOrderInvoice(o.id, null, TUESDAY);
    const d = await docDetail(b.invoiceId);
    expect(d!.doc.amountCents).toBe(27000); // current code: 22000 (the old invoice again)
    expect(d!.balanceCents).toBe(5000); // current code: 0, "Paid"
  });
});

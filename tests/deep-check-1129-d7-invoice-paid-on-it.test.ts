import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Nov 29 08:58 (Admin/Bookkeeping): T7 (payment recorded on a booking's invoice keeps the invoice id) and T8
   (Send invoice on a changed order) together: D7 (= T8 NOT FIXED case). Failed before the fix. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (to: string, subject: string, body: string) => (h.emails.push({ to, subject, body }), { sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { sendOrderInvoice } from "@/lib/invoice-send";
import { recordBookingPayment } from "@/lib/books";
import { docDetail } from "@/lib/invoices";

let orderId = 0;
const TUESDAY = new Date("2027-01-19T17:00:00Z");
beforeAll(async () => {
  process.env.AUTH_SECRET ||= "test-secret-for-invoice-links-1234567890";
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("invoiceEmailOn", true);
  const [c] = await db.insert(schema.customers).values({ name: "Leah", phone: "+18455550111", email: "leah@example.com" }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: c.id, eventDate: "2027-02-10", pickupDate: "2027-02-11", subtotalCents: 22000, totalCents: 22000, deliveryFeeCents: 0, taxCents: 0 } as never).returning();
  orderId = o.id;
});

describe("D7 (T8 completed): the payment was recorded on the invoice (T7 path)", () => {
  it("a $50 service added after the customer paid the $220 invoice: Send invoice emails the old $220 'Paid' invoice", async () => {
    const a = await sendOrderInvoice(orderId, null, TUESDAY);
    // Bookkeeping > Invoices > Record payment on that invoice (T7: markPaid -> recordBookingPayment with the invoice id)
    await recordBookingPayment(orderId, 22000, "check", `invoice-${a.invoiceId}-x1`, "2027-01-19", { invoiceId: a.invoiceId, checkNo: "101" });
    await db.update(schema.orders).set({ paidCents: 22000, servicesCents: 5000, totalCents: 27000 } as never).where(eq(schema.orders.id, orderId));
    const b = await sendOrderInvoice(orderId, null, TUESDAY);
    const d = (await docDetail(b.invoiceId))!;
    // the customer gets an invoice for the $270 booking with $50 due (before the fix: the same $220 invoice, Paid)
    expect({ total: d.doc.amountCents, balance: d.balanceCents }).toEqual({ total: 27000, balance: 5000 });
  });
});

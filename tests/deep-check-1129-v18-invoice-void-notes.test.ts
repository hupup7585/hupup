import { beforeAll, describe, expect, it, vi } from "vitest";

/* Deep check Sun Nov 29, 2026, 2:58 PM, V18 (U14 rest): Send invoice voids the old invoice when the order changed; that
   void wrote "Void: ..." over the invoice's notes (Bookkeeping's own Void keeps them since U14). Now the notes stay. */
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

let orderId = 0;
const TUESDAY = new Date("2027-01-19T17:00:00Z"); // a Tuesday noon, Eastern
beforeAll(async () => {
  process.env.AUTH_SECRET ||= "test-secret-for-invoice-links-1234567890";
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("invoiceEmailOn", true);
  const [c] = await db.insert(schema.customers).values({ name: "Leah", phone: "+18455550111", email: "leah@example.com" }).returning();
  const [cat] = await db.insert(schema.categories).values({ name: "Jumping Balloon" } as never).returning();
  const [p] = await db.insert(schema.products).values({ categoryId: cat.id, name: "Castle", priceCents: 20000, quantity: 2 } as never).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: c.id, eventDate: "2027-02-10", pickupDate: "2027-02-11", subtotalCents: 20000, totalCents: 22000, deliveryFeeCents: 2000, taxCents: 0, paidCents: 22000 } as never).returning();
  await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
  orderId = o.id;
});

describe("V18 Send invoice's automatic void keeps the notes", () => {
  it("the order changed: the old invoice is void with 'Void: ...' and its earlier notes under it", async () => {
    const a = await sendOrderInvoice(orderId, null, TUESDAY);
    await db.update(schema.bookInvoices).set({ notes: "Customer asked for net 15." }).where(eq(schema.bookInvoices.id, a.invoiceId));
    await db.update(schema.orders).set({ totalCents: 25000, subtotalCents: 23000 }).where(eq(schema.orders.id, orderId));
    const b = await sendOrderInvoice(orderId, null, TUESDAY);
    expect(b.invoiceId).not.toBe(a.invoiceId);
    const [old] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, a.invoiceId));
    expect(old.status).toBe("void");
    expect(old.notes).toBe("Void: Replaced by a newer invoice: the order changed\nCustomer asked for net 15.");
  });
});

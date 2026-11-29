import { beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

/* Abraham, Nov 29, 2026, 12:19 AM: send invoices for any order, any time, as often as wanted; every send logged. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (to: string, subject: string, body: string) => (h.emails.push({ to, subject, body }), { sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { invoiceSends, sendOrderInvoice } from "@/lib/invoice-send";

let orderId = 0;
const TUESDAY = new Date("2027-01-19T17:00:00Z"); // a Tuesday noon, Eastern
const SHABBES = new Date("2027-01-23T17:00:00Z"); // Saturday noon, Eastern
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

describe("Send invoice", () => {
  it("any time, as often as wanted: the same invoice each time while the order is the same; each send logged", async () => {
    const a = await sendOrderInvoice(orderId, null, TUESDAY);
    const b = await sendOrderInvoice(orderId, null, TUESDAY);
    expect(a.sent && b.sent).toBe(true);
    expect(b.invoiceId).toBe(a.invoiceId);
    expect(h.emails).toHaveLength(2);
    expect(h.emails[0].to).toBe("leah@example.com");
    expect(h.emails[0].body).toContain("Here is your invoice, Invoice #");
    const log = await invoiceSends(orderId);
    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({ how: "email", to: "leah@example.com", number: a.number });
    const [inv] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, a.invoiceId));
    expect(inv.status).toBe("open");
    expect(inv.amountCents).toBe(22000);
  });
  it("the order changed and nothing was paid on that invoice: a new one replaces it (the old one voided, kept)", async () => {
    const before = (await invoiceSends(orderId))[0];
    await db.update(schema.orders).set({ totalCents: 25000, subtotalCents: 23000 }).where(eq(schema.orders.id, orderId));
    const r = await sendOrderInvoice(orderId, null, TUESDAY);
    expect(r.number).not.toBe(before.number);
    const all = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.orderId, orderId));
    expect(all.filter((x) => x.status === "void")).toHaveLength(1);
  });
  it("deep check Nov 29 T8: a paid booking (its payment booked by the order) that changed gets a new invoice with the new total", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: (await db.select().from(schema.customers).limit(1))[0].id, eventDate: "2027-02-12", pickupDate: "2027-02-13", subtotalCents: 20000, totalCents: 22000, deliveryFeeCents: 2000, taxCents: 0, paidCents: 22000 } as never).returning();
    const [p] = await db.select().from(schema.products).limit(1);
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    await db.insert(schema.bookEntries).values({ kind: "income", source: "auto", entryDate: "2027-02-01", amountCents: 22000, orderId: o.id, category: "Rentals", method: "card" } as never);
    const a = await sendOrderInvoice(o.id, null, TUESDAY);
    // a $50 late-pickup service is added afterwards
    await db.insert(schema.orderServices).values({ orderId: o.id, name: "Late pickup", amountCents: 5000 } as never);
    await db.update(schema.orders).set({ totalCents: 27000 }).where(eq(schema.orders.id, o.id));
    const b = await sendOrderInvoice(o.id, null, TUESDAY);
    expect(b.invoiceId).not.toBe(a.invoiceId);
    const [inv] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, b.invoiceId));
    expect(inv.amountCents).toBe(27000);
  });
  it("deep check Nov 29 T9: a total set by hand (more than the lines): the invoice adds up to it with a Rentals line, and sending again keeps it", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "PENDING_PAYMENT", channel: "POS", customerId: (await db.select().from(schema.customers).limit(1))[0].id, eventDate: "2027-02-14", pickupDate: "2027-02-15", subtotalCents: 20000, totalCents: 25000, deliveryFeeCents: 2000, taxCents: 0, paidCents: 0 } as never).returning();
    const [p] = await db.select().from(schema.products).limit(1);
    await db.insert(schema.orderItems).values({ orderId: o.id, productId: p.id, qty: 1, unitPriceCents: 20000 });
    const a = await sendOrderInvoice(o.id, null, TUESDAY);
    const b = await sendOrderInvoice(o.id, null, TUESDAY);
    const c = await sendOrderInvoice(o.id, null, TUESDAY);
    expect(new Set([a.invoiceId, b.invoiceId, c.invoiceId]).size).toBe(1);
    const [inv] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, a.invoiceId));
    expect(inv.amountCents).toBe(25000);
    const lines = await db.select().from(schema.bookInvoiceLines).where(eq(schema.bookInvoiceLines.invoiceId, a.invoiceId));
    expect(lines.find((l) => l.description === "Rentals")).toBeTruthy();
  });
  it("sent during Shabbes: held and goes out right after, with a note", async () => {
    const n = h.emails.length;
    const r = await sendOrderInvoice(orderId, null, SHABBES);
    expect(r.sent).toBe(false);
    expect(r.held).not.toBeNull();
    expect(h.emails.length).toBe(n);
    const drafts = await db.select().from(schema.inboxDrafts);
    expect(drafts.at(-1)!.sendAt!.getTime()).toBe(r.held!.getTime());
    expect((await invoiceSends(orderId))[0].held).not.toBeNull();
  });
  it("no email on the customer: a plain message, nothing logged", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-02-10", pickupDate: "2027-02-11", subtotalCents: 1000, totalCents: 1000 } as never).returning();
    await expect(sendOrderInvoice(o.id, null, TUESDAY)).rejects.toThrow(/no email address/);
    expect(await invoiceSends(o.id)).toHaveLength(0);
  });
  it("Owner and Secretary only; on the order page and the customer page", () => {
    expect(readFileSync("src/app/admin/(app)/orders/[id]/invoice-send-actions.ts", "utf8")).toContain('requireStaff(["owner", "secretary"])');
    expect(readFileSync("src/app/admin/(app)/orders/[id]/page.tsx", "utf8")).toContain("data-send-invoice");
    expect(readFileSync("src/app/admin/(app)/customers/[id]/page.tsx", "utf8")).toContain("data-customer-send-invoice");
  });
});

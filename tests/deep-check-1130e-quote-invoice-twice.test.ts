import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 06:00 A24: "Turn into an invoice" (and "Invoice from a booking") pressed twice made two invoices. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendEmail: async () => ({ sent: true }) }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { createDoc, docFromBooking, issueDoc, makeOnce, quoteToInvoice } from "@/lib/invoices";

describe("A24: pressed twice makes one document", () => {
  it("Turn into an invoice", async () => {
    const q = await createDoc({ kind: "quote", customerName: "A24 Co", issueDate: "2027-02-01", lines: [{ description: "Bounce house", qty: 1, unitCents: 10000 }] } as never, null);
    await issueDoc(q.id, null);
    const r = await Promise.allSettled([quoteToInvoice(q.id, null), quoteToInvoice(q.id, null)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const invoices = (await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.customerName, "A24 Co"))).filter((d) => d.kind === "invoice");
    expect(invoices).toHaveLength(1);
    const [quote] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, q.id));
    expect(quote.relatedInvoiceId).toBe(invoices[0].id);
  });
  it("Invoice from a booking (the claim the action uses)", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-03-10", pickupDate: "2027-03-11", subtotalCents: 10000, totalCents: 10000, deliveryAddress: "1 Main St, Monroe" }).returning();
    const make = () => makeOnce(`from-booking:${o.id}:invoice`, 15, null, () => docFromBooking(o.id, "invoice", null));
    const r = await Promise.allSettled([make(), make()]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect((await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.orderId, o.id)))).toHaveLength(1);
  });
  it("a refused try lets go of the claim, so a retry works", async () => {
    await expect(makeOnce("a24-retry", 60, null, async () => { throw new Error("no"); })).rejects.toThrow("no");
    expect(await makeOnce("a24-retry", 60, null, async () => 7)).toBe(7);
  });
});

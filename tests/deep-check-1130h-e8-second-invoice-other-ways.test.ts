import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30, 2026 21:00 E8: D20 refused a second invoice for a booking only on "Invoice from booking". A
   booking number typed on a new invoice, or a quote made from the booking turned into an invoice, still made a
   second open invoice, so the booking was owed twice in "Customers owe". The check is now in createDoc. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { BooksError } from "@/lib/books";
import { createDoc, issueDoc, quoteToInvoice } from "@/lib/invoices";

const line = [{ description: "Castle", qty: 1, unitCents: 15000 }];
const base = { customerName: "Test Family", issueDate: "2027-02-01", lines: line };
const invoicesOf = async (orderId: number) => (await db.select().from(schema.bookInvoices).where(and(eq(schema.bookInvoices.orderId, orderId), eq(schema.bookInvoices.kind, "invoice")))).filter((d) => d.status !== "void");

describe("E8 one open invoice per booking, every way in", () => {
  it("a typed booking number and a quote turned into an invoice are refused while an invoice exists", async () => {
    const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", eventDate: "2027-02-10", pickupDate: "2027-02-11", subtotalCents: 15000, totalCents: 15000 }).returning();
    await createDoc({ ...base, kind: "invoice", orderId: o.id }, null);
    await expect(createDoc({ ...base, kind: "invoice", orderId: o.id }, null)).rejects.toThrow(/already has invoice/);
    const q = await createDoc({ ...base, kind: "quote", orderId: o.id }, null);
    await issueDoc(q.id, null);
    await expect(quoteToInvoice(q.id, null)).rejects.toBeInstanceOf(BooksError);
    expect(await invoicesOf(o.id)).toHaveLength(1);
    // after a void it works again
    await db.update(schema.bookInvoices).set({ status: "void" }).where(and(eq(schema.bookInvoices.orderId, o.id), eq(schema.bookInvoices.kind, "invoice")));
    await createDoc({ ...base, kind: "invoice", orderId: o.id }, null);
    expect(await invoicesOf(o.id)).toHaveLength(1);
    // invoices with no booking are not limited
    await createDoc({ ...base, kind: "invoice" }, null);
    await createDoc({ ...base, kind: "invoice" }, null);
  });
});

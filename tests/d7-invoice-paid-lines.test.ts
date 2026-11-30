import { beforeAll, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/* Decision D7 (Abraham, Sun Nov 29, 2026, 3:00 PM ET): after a paid booking changes, "Send invoice" makes ONE new
   invoice for the new total that counts the earlier payment. On it, each payment the customer made is its own line
   "Paid: {amount}", then one "Total due: {amount}" (the balance left; "$0.00" when nothing is left). The same invoice
   is the Admin view, the customer's own page (print / PDF) and what the email links to. */
const h = vi.hoisted(() => ({ emails: [] as { to: string; subject: string; body: string }[] }));
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), sendEmail: async (to: string, subject: string, body: string) => (h.emails.push({ to, subject, body }), { sent: true }) }));

import { and, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { sendOrderInvoice } from "@/lib/invoice-send";
import { recordBookingPayment } from "@/lib/books";
import { docDetail } from "@/lib/invoices";
import { loadWords } from "@/lib/customer-words";
import InvoiceDocument from "@/components/InvoiceDocument";

const TUESDAY = new Date("2027-01-19T17:00:00Z");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const paidLines = (html: string) => [...html.matchAll(/data-invoice-paid[^>]*><span>([^<]*)<\/span><span>([^<]*)<\/span>/g)].map((x) => `${x[1]} ${x[2]}`);
const totalDue = (html: string) => /data-invoice-total-due[^>]*><span>([^<]*)<\/span><span>([^<]*)<\/span>/.exec(html)!.slice(1).join(" ");

async function booking(phone: string, total: number) {
  const [c] = await db.insert(schema.customers).values({ name: "Leah", phone, email: `${phone.slice(-4)}@example.com` }).returning();
  const [o] = await db.insert(schema.orders).values({ status: "CONFIRMED", channel: "POS", customerId: c.id, eventDate: "2027-02-10", pickupDate: "2027-02-11", subtotalCents: total, totalCents: total, deliveryFeeCents: 0, taxCents: 0 } as never).returning();
  return o.id;
}
const render = async (invoiceId: number) => renderToStaticMarkup(createElement(InvoiceDocument, { d: (await docDetail(invoiceId))! }));

beforeAll(async () => {
  process.env.AUTH_SECRET ||= "test-secret-for-invoice-links-1234567890";
  const { saveSetting } = await import("@/lib/settings");
  await saveSetting("invoiceEmailOn", true);
  await loadWords();
});

describe("D7: the new invoice after a paid booking changed", () => {
  it("Abraham's example: new total $300.00, paid $232.47: 'Paid: $232.47' then 'Total due: $67.53' (one new invoice)", async () => {
    const id = await booking("+18455550701", 23247);
    const a = await sendOrderInvoice(id, null, TUESDAY);
    await recordBookingPayment(id, 23247, "sola", "R1", "2027-01-19");
    await db.update(schema.orders).set({ paidCents: 23247, servicesCents: 6753, totalCents: 30000 } as never).where(eq(schema.orders.id, id));
    const b = await sendOrderInvoice(id, null, TUESDAY);
    expect(b.invoiceId).not.toBe(a.invoiceId);
    const open = await db.select().from(schema.bookInvoices).where(and(eq(schema.bookInvoices.orderId, id), eq(schema.bookInvoices.status, "open")));
    expect(open.map((i) => i.id)).toEqual([b.invoiceId]); // ONE invoice for the new total, no second one for the difference
    const html = await render(b.invoiceId);
    expect(paidLines(html)).toEqual(["Paid: $232.47"]);
    expect(totalDue(html)).toBe("Total due: $67.53");
    expect(text(html)).toContain("Total $300 Paid: $232.47 Total due: $67.53"); // in this order, under the total
    // the email sends the customer to this same invoice
    expect(h.emails.at(-1)!.body).toContain("/invoice/");
  });

  it("several payments: each its own 'Paid' line, then one 'Total due'; a payment recorded on the replaced invoice counts too", async () => {
    const id = await booking("+18455550702", 20000);
    const a = await sendOrderInvoice(id, null, TUESDAY);
    await recordBookingPayment(id, 5000, "cash", "C1", "2027-01-18");
    await recordBookingPayment(id, 10000, "check", `invoice-${a.invoiceId}-x1`, "2027-01-19", { invoiceId: a.invoiceId, checkNo: "101" });
    await db.update(schema.orders).set({ paidCents: 15000, servicesCents: 5000, totalCents: 25000 } as never).where(eq(schema.orders.id, id));
    const b = await sendOrderInvoice(id, null, TUESDAY);
    const html = await render(b.invoiceId);
    expect(paidLines(html)).toEqual(["Paid: $50.00", "Paid: $100.00"]);
    expect(totalDue(html)).toBe("Total due: $100.00");
  });

  it("nothing left: 'Total due: $0.00'", async () => {
    const id = await booking("+18455550703", 12000);
    await recordBookingPayment(id, 12000, "sola", "R3", "2027-01-19");
    await db.update(schema.orders).set({ paidCents: 12000 } as never).where(eq(schema.orders.id, id));
    const b = await sendOrderInvoice(id, null, TUESDAY);
    const html = await render(b.invoiceId);
    expect(paidLines(html)).toEqual(["Paid: $120.00"]);
    expect(totalDue(html)).toBe("Total due: $0.00");
  });
});

describe("D7: one invoice everywhere", () => {
  it("the Admin invoice view and the customer's own page (print / PDF, the email's link) both show this invoice", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/app/admin/(app)/bookkeeping/invoice/[id]/page.tsx", "src/app/invoice/[id]/page.tsx"]) expect(readFileSync(f, "utf8"), f).toMatch(/<InvoiceDocument d=\{d\}/);
  });
});

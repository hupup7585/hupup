import { describe, expect, it, vi } from "vitest";

/* Deep check Nov 30 06:00 A3: paying an invoice with no booking booked no sales tax (the sales tax report showed it as a
   tax-exempt sale). A4: Save on that payment, or Pay on a bill, pressed twice recorded the money twice. */
vi.mock("@/lib/db", async () => {
  const { createMemoryDb } = await import("./helpers/memory-db");
  const m = await createMemoryDb();
  return { db: m.db, schema: m.schema };
});
vi.mock("@/lib/books", async (orig) => ({ ...(await orig<typeof import("@/lib/books")>()), requireBooks: async () => ({ userId: null, role: "owner" }) }));
vi.mock("@/lib/notify", () => ({ sendSms: async () => ({ sent: true }), sendMessage: async () => ({ sent: true }), sendOrderText: async () => ({ texted: true }), sendEmail: async () => ({ sent: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { url: u }); } }));

import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
async function taxableInvoice(name: string, taxExempt = false) {
  const { createDoc, issueDoc } = await import("@/lib/invoices");
  const d = await createDoc({ kind: "invoice", customerName: name, issueDate: "2027-02-01", lines: [{ description: "Bounce house", qty: 1, unitCents: 10000 }], taxCents: 813, taxExempt } as never, null);
  await issueDoc(d.id, null);
  const [inv] = await db.select().from(schema.bookInvoices).where(eq(schema.bookInvoices.id, d.id));
  return inv;
}
const pay = async (id: number, amount: string) => {
  const { payInvoiceAction } = await import("@/app/admin/(app)/bookkeeping/actions");
  const u = await payInvoiceAction(form({ invoiceId: String(id), amount, date: "2027-02-05", method: "check", checkNo: "1201" })).catch((e: { url?: string }) => e.url);
  return u;
};
const entries = (invoiceId: number) => db.select().from(schema.bookEntries).where(eq(schema.bookEntries.invoiceId, invoiceId));

describe("A3: an invoice payment carries its sales tax", () => {
  it("$100 + $8.13 tax paid in full: $8.13 tax booked, nothing counted as exempt", async () => {
    const inv = await taxableInvoice("A3 Full");
    expect(inv.amountCents).toBe(10813);
    await pay(inv.id, "108.13");
    const [e] = await entries(inv.id);
    expect(e.taxCents).toBe(813);
    const { salesTaxSummary } = await import("@/lib/books-reports");
    const rows = (await salesTaxSummary("2027-02-05", "2027-02-05")) as unknown as { rows?: { taxCents: number; exemptCents: number }[] } | { taxCents: number; exemptCents: number }[];
    const list = Array.isArray(rows) ? rows : (rows.rows ?? []);
    expect(list.reduce((a, r) => a + r.taxCents, 0)).toBe(813);
    expect(list.reduce((a, r) => a + r.exemptCents, 0)).toBe(0);
  });
  it("paid in two halves: the tax is split and never more than the invoice's tax", async () => {
    const inv = await taxableInvoice("A3 Half");
    await pay(inv.id, "54.07");
    await new Promise((r) => setTimeout(r, 5));
    await pay(inv.id, "54.06");
    const es = await entries(inv.id);
    expect(es).toHaveLength(2);
    expect(es.reduce((a, e) => a + e.taxCents, 0)).toBe(813);
  });
  it("a tax-exempt invoice books no tax", async () => {
    const inv = await taxableInvoice("A3 Exempt", true);
    await pay(inv.id, String(inv.amountCents / 100));
    const [e] = await entries(inv.id);
    expect(e.taxCents).toBe(0);
  });
});

describe("A4: pressed twice records the money once", () => {
  it("invoice with no booking", async () => {
    const inv = await taxableInvoice("A4 Twice");
    await Promise.all([pay(inv.id, "108.13"), pay(inv.id, "108.13")]);
    expect(await entries(inv.id)).toHaveLength(1);
  });
  it("bill", async () => {
    const { addBillAction, payBillAction } = await import("@/app/admin/(app)/bookkeeping/actions");
    await addBillAction(form({ vendor: "A4 Vendor", billDate: "2027-02-01", dueDate: "2027-02-15", amount: "250.00", category: "Supplies" })).catch(() => undefined);
    const [b] = await db.select().from(schema.bookBills).where(eq(schema.bookBills.vendor, "A4 Vendor"));
    const press = () => payBillAction(form({ billId: String(b.id), amount: "250.00", date: "2027-02-05", method: "check", checkNo: "1201" })).catch(() => undefined);
    await Promise.all([press(), press()]);
    expect(await db.select().from(schema.bookEntries).where(eq(schema.bookEntries.billId, b.id))).toHaveLength(1);
  });
});
